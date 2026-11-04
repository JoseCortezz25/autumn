#!/usr/bin/env bash
#
# Builds the Windows release artifacts of the desktop app from Linux/WSL.
#
# Tauri only supports the MSVC Windows target, so the cross build swaps the
# cargo runner for cargo-xwin, which downloads the Windows SDK and CRT. MSI
# bundles need WiX, which only runs on Windows: this produces the NSIS setup
# executable instead.
#
# The LLVM and NSIS toolchains are unpacked under ~/.local instead of installed
# system-wide, so no sudo is required. Both are only present on the PATH while
# this script runs.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="x86_64-pc-windows-msvc"

LLVM_ROOT="${HOME}/.local/llvm20"
LLVM_BIN="${LLVM_ROOT}/usr/lib/llvm-20/bin"
LLVM_LIB="${LLVM_ROOT}/usr/lib/x86_64-linux-gnu"
NSIS_WRAPPER="${HOME}/.local/nsis-wrapper"

RELEASE_DIR="${REPO_ROOT}/src-tauri/target/${TARGET}/release"

fail() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

if [[ "$(uname -s)" != "Linux" ]]; then
  fail "this script cross-compiles from Linux/WSL; on Windows run: pnpm tauri build"
fi

command -v pnpm >/dev/null 2>&1 || fail "pnpm is not installed"
# whisper-rs-sys builds whisper.cpp through CMake with the Ninja generator.
command -v cmake >/dev/null 2>&1 || fail "cmake is not installed"
command -v ninja >/dev/null 2>&1 || fail "ninja is not installed"

# llvm-rc compiles the Windows resource file (tauri-winres hardcodes it for
# MSVC targets), lld-link is the linker and clang-cl builds C dependencies
# such as the bundled SQLite in rusqlite and whisper.cpp.
for tool in llvm-rc lld-link; do
  [[ -x "${LLVM_BIN}/${tool}" ]] || fail "missing ${tool} in ${LLVM_BIN}"
done

# The clang-20 package ships clang but not the clang-cl driver name.
[[ -x "${LLVM_BIN}/clang-cl" ]] ||
  fail "missing ${LLVM_BIN}/clang-cl; create it with: ln -s clang ${LLVM_BIN}/clang-cl"

[[ -d "${LLVM_LIB}" ]] || fail "missing LLVM shared libraries in ${LLVM_LIB}"

# bindgen (via whisper-rs) dlopens libclang at build time; it comes from the
# libclang1-18 deb, which is not part of the clang-18/lld-18/llvm-18 set.
compgen -G "${LLVM_LIB}/libclang-*.so*" >/dev/null || fail "missing libclang in ${LLVM_LIB}"

# tauri-bundler invokes makensis with a sanitized environment, so the wrapper
# pins NSISDIR to the local tree instead of the path baked into the binary.
[[ -x "${NSIS_WRAPPER}/makensis" ]] || fail "missing ${NSIS_WRAPPER}/makensis"

export PATH="${LLVM_BIN}:${NSIS_WRAPPER}:${PATH}"
export LD_LIBRARY_PATH="${LLVM_LIB}${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
export LIBCLANG_PATH="${LLVM_LIB}"
export XWIN_ACCEPT_LICENSE=1


cd "${REPO_ROOT}"
pnpm tauri build --runner cargo-xwin --target "${TARGET}" --bundles nsis

printf '\nWindows artifacts:\n'
ls -lh \
  "${RELEASE_DIR}/notacion.exe" \
  "${RELEASE_DIR}/notacion-mcp.exe" \
  "${RELEASE_DIR}/bundle/nsis/"*-setup.exe
