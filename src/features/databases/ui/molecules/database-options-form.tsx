import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { TextInput } from '@/shared/ui/atoms/text-input';
import { sharedMessages } from '@/shared/i18n/messages';
import { parseOptionList } from '../../model/column-value';
import { databaseMessages } from '../../messages';

export interface DatabaseOptionsFormProps {
  initialOptions: ReadonlyArray<string>;
  onSave: (options: string[]) => void;
  onCancel: () => void;
}

/** Edits a select column's options as comma-separated text. */
export function DatabaseOptionsForm({
  initialOptions,
  onSave,
  onCancel
}: DatabaseOptionsFormProps) {
  const [text, setText] = useState(initialOptions.join(', '));

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const options = parseOptionList(text);
    if (options.length > 0) {
      onSave(options);
    }
  }

  return (
    <form className="database-options-form" onSubmit={handleSubmit}>
      <TextInput
        aria-label={databaseMessages.optionsLabel}
        value={text}
        onChange={event => setText(event.target.value)}
      />
      <Button type="submit" variant="primary" size="sm">
        {databaseMessages.optionsSave}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
        {sharedMessages.actions.cancel}
      </Button>
    </form>
  );
}
