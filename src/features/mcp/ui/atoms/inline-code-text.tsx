import './inline-code-text.css';

export interface InlineCodeTextProps {
  /** Copy where `backtick-wrapped` segments render as code. */
  text: string;
}

export function InlineCodeText({ text }: InlineCodeTextProps) {
  return text.split('`').map((segment, index) =>
    index % 2 === 1 ? (
      <code key={index} className="inline-code">
        {segment}
      </code>
    ) : (
      segment
    )
  );
}
