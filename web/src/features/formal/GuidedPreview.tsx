import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Form } from "./shared";
import "./guided-preview.css";

export function GuidedPreview({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section className="guided-preview" aria-labelledby={heading}>
      <header>
        <h3 id={heading}>{title}</h3>
        {hint && <p>{hint}</p>}
      </header>
      {children}
    </section>
  );
}

export function GuidedForm({
  children,
  preview,
  ...form
}: Omit<ComponentProps<typeof Form>, "onChange"> & {
  preview: (draft: FormData | null) => ReactNode;
}) {
  const [draft, setDraft] = useState<FormData | null>(null);
  return (
    <div className="guided-form">
      <Form {...form} onChange={setDraft}>
        <div className="guided-layout">
          <div className="guided-fields">{children}</div>
          {preview(draft)}
        </div>
      </Form>
    </div>
  );
}
