import { type CSSProperties, Fragment, useId, useRef } from 'react';

import { CopyButton } from './CopyButton.tsx';

interface Props {
  label: string;
  command: string;
}

/** The commands of a chain ("a && b"), each with its "&&", so a line breaks only between them. */
const parts = (command: string) => command.split(/(?<=&&) /);

/** A command shown in full (it wraps on narrow screens instead of being cut off) with a Copy button. */
export function CopyCommand({ label, command }: Props) {
  const code = useRef<HTMLElement>(null);
  const labelId = useId();
  const chain = parts(command);
  // room for the longest part: where that does not fit beside Copy, Copy moves below (see settings.css)
  const longest = { '--longest': `${Math.max(...chain.map((p) => p.length))}ch` } as CSSProperties;

  return (
    <div className="copy-command" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="copy-command-label">
        {label}
      </span>
      <div className="copy-row">
        <code ref={code} style={longest}>
          {chain.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className="copy-command-part">{part}</span>
            </Fragment>
          ))}
        </code>
        <CopyButton value={command} field={code} />
      </div>
    </div>
  );
}
