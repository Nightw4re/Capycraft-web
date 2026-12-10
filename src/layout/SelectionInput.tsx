import type { ComponentProps } from 'react';
import './selection-input.css';

type Props = Omit<ComponentProps<'input'>, 'type'>;

export function Checkbox({ className, ...props }: Props) {
  return <input {...props} type="checkbox" className={['selection-input', className].filter(Boolean).join(' ')} />;
}

export function RadioButton({ className, ...props }: Props) {
  return <input {...props} type="radio" className={['selection-input', className].filter(Boolean).join(' ')} />;
}
