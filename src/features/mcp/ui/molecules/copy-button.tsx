import { Button } from '@/shared/ui/atoms/button';
import './copy-button.css';

export interface CopyButtonProps {
  /** Visible verb ("Copy") and its confirmation ("Copied"). */
  copyText: string;
  copiedText: string;
  /** What is copied, appended for assistive tech ("server path"). */
  subject: string;
  isCopied: boolean;
  onCopy: () => void;
}

/** Copy action whose accessible name starts with its visible text. */
export function CopyButton({
  copyText,
  copiedText,
  subject,
  isCopied,
  onCopy
}: CopyButtonProps) {
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={isCopied ? 'check' : 'copy'}
      className={isCopied ? 'copy-button copy-button--copied' : 'copy-button'}
      onClick={onCopy}
    >
      {isCopied ? copiedText : copyText}
      <span className="copy-button__subject"> {subject}</span>
    </Button>
  );
}
