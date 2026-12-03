import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { forwardRef } from "react";
import { cn } from "@/lib/utils/cn";
import { formatPhoneInput } from "@/lib/utils/phone";
import { formatEmailInput, formatPersonName } from "@/lib/utils/text-format";

export function FieldLabel({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-sm font-medium text-brand-graphite", className)} {...props} />;
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="mt-1.5 text-xs text-red-600">{children}</p>;
}

// 16px no mobile: abaixo disso o Safari do iOS dá zoom na página ao focar o campo.
const baseInputClass =
  "w-full rounded-xl border border-brand-beige bg-white px-4 py-3 text-base text-brand-graphite sm:text-sm placeholder:text-brand-graphite/40 outline-none transition focus:border-brand-moss focus:ring-2 focus:ring-brand-sage/30";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref
) {
  return <input ref={ref} className={cn(baseInputClass, className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cn(baseInputClass, "min-h-28 resize-y", className)} {...props} />;
  }
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, ...props },
  ref
) {
  return <select ref={ref} className={cn(baseInputClass, "cursor-pointer bg-white", className)} {...props} />;
});

type InputProps = InputHTMLAttributes<HTMLInputElement>;

/**
 * Campos que se arrumam sozinhos. Funcionam com `value`/`onChange` e com o `register`
 * do react-hook-form: o valor do evento já chega formatado ao `onChange`.
 */
export const PhoneInput = forwardRef<HTMLInputElement, InputProps>(function PhoneInput({ onChange, value, ...props }, ref) {
  return (
    <Input
      ref={ref}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="(16) 99999-9999"
      maxLength={16}
      {...props}
      {...(typeof value === "string" ? { value: formatPhoneInput(value) } : {})}
      onChange={(e) => {
        e.target.value = formatPhoneInput(e.target.value);
        onChange?.(e);
      }}
    />
  );
});

export const EmailInput = forwardRef<HTMLInputElement, InputProps>(function EmailInput({ onChange, ...props }, ref) {
  return (
    <Input
      ref={ref}
      type="email"
      inputMode="email"
      autoComplete="email"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      {...props}
      onChange={(e) => {
        e.target.value = formatEmailInput(e.target.value);
        onChange?.(e);
      }}
    />
  );
});

/** Nome de pessoa: ao sair do campo, "maria da silva" vira "Maria da Silva". */
export const NameInput = forwardRef<HTMLInputElement, InputProps>(function NameInput({ onChange, onBlur, ...props }, ref) {
  return (
    <Input
      ref={ref}
      autoComplete="name"
      autoCapitalize="words"
      {...props}
      onChange={onChange}
      onBlur={(e) => {
        const formatted = formatPersonName(e.target.value);
        if (formatted !== e.target.value) {
          e.target.value = formatted;
          onChange?.(e);
        }
        onBlur?.(e);
      }}
    />
  );
});
