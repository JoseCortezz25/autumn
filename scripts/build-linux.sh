#!/usr/bin/env bash
#
# Builds the Linux desktop app (and its MCP sidecar) on Ubuntu/Debian, Fedora
# and Arch Linux.
#
# Examples:
#   scripts/build-linux.sh --install-deps
#   scripts/build-linux.sh --bundles deb,appimage
#   scripts/build-linux.sh --no-bundle
#
# `--install-deps` installs the distro packages and, when missing, the Rust,
# Node 22, pnpm and Bun toolchains. It uses sudo unless already running as
# root, so it is safe to call from a fresh container.
#
# Everything not understood by this script is forwarded to `tauri build`.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_VERSION="${NODE_VERSION:-v22.14.0}"

INSTALL_DEPS=false
FORWARDED=()

usage() {
  cat <<'EOF'
Usage: scripts/build-linux.sh [--install-deps] [tauri build options]

  --install-deps   install distro packages and missing toolchains
  --bundles LIST   forwarded to `tauri build` (deb,rpm,appimage)
  --no-bundle      compile only, no installer bundle
  -h, --help       show this help

Supported distributions: Ubuntu/Debian, Fedora, Arch Linux.
EOF
}

fail() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

while (($# > 0)); do
  case "$1" in
  --install-deps)
    INSTALL_DEPS=true
    shift
    ;;
  -h | --help)
    usage
    exit 0
    ;;
  *)
    FORWARDED+=("$1")
    shift
    ;;
  esac
done

detect_distro() {
  [[ -r /etc/os-release ]] || fail "cannot read /etc/os-release"
  # shellcheck disable=SC1091
  . /etc/os-release
  case " ${ID:-} ${ID_LIKE:-} " in
  *debian* | *ubuntu*) printf 'debian' ;;
  *fedora*) printf 'fedora' ;;
  *arch*) printf 'arch' ;;
  *) fail "unsupported distribution: ${PRETTY_NAME:-unknown} (expected Ubuntu/Debian, Fedora or Arch)" ;;
  esac
}

as_root() {
  if [[ $EUID -eq 0 ]]; then
    "$@"
  else
    command -v sudo >/dev/null 2>&1 || fail "sudo is required to install dependencies"
    sudo "$@"
  fi
}

install_debian_deps() {
  as_root apt-get update
  local packages=(
    build-essential curl wget file unzip git pkg-config
    libwebkit2gtk-4.1-dev libgtk-3-dev libxdo-dev libssl-dev
    libayatana-appindicator3-dev librsvg2-dev libasound2-dev
    libclang-dev cmake patchelf
  )
  # FUSE 2 is needed to run the AppImage tooling. Ubuntu 24.04 renamed it.
  if apt-cache show libfuse2 >/dev/null 2>&1; then
    packages+=(libfuse2)
  else
    packages+=(libfuse2t64)
  fi

  as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${packages[@]}"
}

install_fedora_deps() {
  as_root dnf install -y \
    webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel \
    libxdo-devel openssl-devel alsa-lib-devel \
    clang clang-devel cmake gcc gcc-c++ make patchelf fuse fuse-libs \
    curl wget file unzip git pkgconf
}

install_arch_deps() {
  local packages=(
    base-devel webkit2gtk-4.1 gtk3 libappindicator librsvg openssl alsa-lib
    xdotool clang cmake patchelf fuse2 curl wget file unzip git pkgconf
  )
  # A container is disposable, so a full sync cannot break anything. On a real
  # Arch system a partial upgrade can, so there we only install what is missing.
  if [[ -f /.dockerenv ]]; then
    as_root pacman -Syu --needed --noconfirm "${packages[@]}"
  else
    as_root pacman -S --needed --noconfirm "${packages[@]}"
  fi
}

ensure_rust() {
  if ! command -v cargo >/dev/null 2>&1; then
    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
      sh -s -- -y --profile minimal
  fi
  export PATH="${HOME}/.cargo/bin:${PATH}"
  command -v cargo >/dev/null 2>&1 || fail "cargo is not available"
}

ensure_node() {
  export PATH="${HOME}/.local/node/bin:${PATH}"
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -p 'process.versions.node.split(".")[0]')"
    if ((major >= 22)); then
      return
    fi
  fi

  local arch
  case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) fail "unsupported CPU architecture: $(uname -m)" ;;
  esac

  local archive="node-${NODE_VERSION}-linux-${arch}.tar.xz"
  local directory="${HOME}/.local/${archive%.tar.xz}"
  mkdir -p "${HOME}/.local"
  curl -fsSL "https://nodejs.org/dist/${NODE_VERSION}/${archive}" -o "/tmp/${archive}"
  tar -xJf "/tmp/${archive}" -C "${HOME}/.local"
  ln -sfn "${directory}" "${HOME}/.local/node"
  export PATH="${HOME}/.local/node/bin:${PATH}"
  command -v node >/dev/null 2>&1 || fail "Node.js could not be installed"
}

ensure_pnpm() {
  if ! command -v pnpm >/dev/null 2>&1; then
    npm install --global pnpm@10
  fi
}

ensure_bun() {
  if ! command -v bun >/dev/null 2>&1; then
    curl -fsSL https://bun.sh/install | bash
  fi
  export PATH="${HOME}/.bun/bin:${PATH}"
  command -v bun >/dev/null 2>&1 || fail "Bun could not be installed"
}

ensure_toolchains() {
  ensure_rust
  ensure_node
  ensure_pnpm
  ensure_bun
}

DISTRO="$(detect_distro)"

if [[ "${INSTALL_DEPS}" == true ]]; then
  case "${DISTRO}" in
  debian) install_debian_deps ;;
  fedora) install_fedora_deps ;;
  arch) install_arch_deps ;;
  esac
fi

ensure_toolchains

# Distro-native default: Debian and Ubuntu ship .deb plus a portable AppImage,
# Fedora ships .rpm, and Arch has no native installer format (AppImage only).
HAS_BUNDLE_ARG=false
for argument in "${FORWARDED[@]-}"; do
  case "${argument}" in
  --bundles | --bundles=* | --no-bundle) HAS_BUNDLE_ARG=true ;;
  esac
done

if [[ "${HAS_BUNDLE_ARG}" == false ]]; then
  case "${DISTRO}" in
  debian) FORWARDED+=(--bundles deb,appimage) ;;
  fedora) FORWARDED+=(--bundles rpm) ;;
  arch) FORWARDED+=(--bundles appimage) ;;
  esac
fi

cd "${REPO_ROOT}"
pnpm install --frozen-lockfile
pnpm tauri build "${FORWARDED[@]}"
