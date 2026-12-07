import type { ComponentProps, ReactNode } from 'react';

/** Fields side by side on one line: every control shares one top and one height (`--control-height`), whether or not
 * it has a label above it, and the row wraps by itself when it runs out of room. Each child is a `Field`. The rule
 * and its browser check are in docs/agents/interface.md (Alignment). */
export function FieldRow({ className, ...props }: ComponentProps<'div'>) {
 return <div {...props} className={className ? `field-row ${className}` : 'field-row'}/>;
}

type FieldProps = {
 /** The words above the control. A control without them (the row's button) sits on the same line as the others. */
 label?: ReactNode;
 /** The control is a set of buttons (`Segmented`), which a `<label>` cannot wrap: its words are drawn the same way. */
 group?: boolean;
 /** As wide as its control instead of sharing the row's spare room: a switch, a button. */
 fit?: boolean;
 children: ReactNode;
};

/** One place in a `FieldRow`: the label's line, then the control. */
export function Field({ label, group, fit, children }: FieldProps) {
 const text = label === undefined ? null : <span className="field-label">{label}</span>;
 if (text && !group) return <label className="field" data-fit={fit || undefined}>{text}{children}</label>;
 return <div className="field" data-fit={fit || undefined}>{text}{children}</div>;
}
