import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Option = { value: string | number; children: ReactNode; disabled?: boolean };
type Props = {
  value?: string | number;
  defaultValue?: string | number;
  id?: string;
  onChange: (event: { target: { value: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  'aria-label': string;
};

// The document inspector keeps its existing declarative option lists while
// sharing the dashboard's keyboard, focus and popup behavior.
export function SiteEditorSelect({ value, defaultValue = '', id, onChange, children, className, disabled, 'aria-label': label }: Props) {
  const [internalValue, setInternalValue] = useState(String(defaultValue));
  const empty = '__intendant_empty_option__';
  const options = Children.toArray(children).filter(isValidElement<Option>);
  return <Select value={String(value ?? internalValue) || empty} disabled={disabled} onValueChange={next => {
    const event = { target: { value: next === empty ? '' : next } };
    onChange(event);
    setInternalValue(event.target.value);
  }}>
    <SelectTrigger id={id} aria-label={label} className={className}><SelectValue /></SelectTrigger>
    <SelectContent>{options.map(option => <SelectItem key={String(option.props.value)} value={String(option.props.value) || empty} disabled={option.props.disabled}>{option.props.children}</SelectItem>)}</SelectContent>
  </Select>;
}
