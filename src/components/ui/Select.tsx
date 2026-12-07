"use client";

import {
  Children,
  forwardRef,
  isValidElement,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { SelectMenu, type MenuOption } from "@/components/ui/SelectMenu";

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

function optionsOf(children: ReactNode, out: MenuOption[] = []): MenuOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    if (el.type === "option") {
      const label = textOf(el.props.children);
      out.push({ value: el.props.value == null ? label : String(el.props.value), label, disabled: el.props.disabled });
    } else {
      optionsOf(el.props.children, out);
    }
  });
  return out;
}

const valueDescriptor =
  typeof window === "undefined" ? undefined : Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

/**
 * Mesma API de um <select> (children <option>, value/defaultValue, onChange, name, ref do
 * react-hook-form), com o menu do painel no lugar da lista do sistema. Um <select> nativo
 * invisível continua por baixo: é ele que o formulário envia, valida (required) e que o
 * `register` lê; a escolha no menu muda o valor dele e dispara um "change" de verdade.
 */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  {
    className,
    id,
    children,
    disabled,
    title,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
    ...props
  },
  ref
) {
  const nativeRef = useRef<HTMLSelectElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const options = useMemo(() => optionsOf(children), [children]);
  const controlled = props.value !== undefined;
  const [domValue, setDomValue] = useState(() =>
    props.defaultValue != null ? String(props.defaultValue) : options.find((o) => !o.disabled)?.value ?? ""
  );
  const value = controlled ? String(props.value ?? "") : domValue;

  const sync = useCallback(() => {
    if (nativeRef.current) setDomValue(nativeRef.current.value);
  }, []);

  // reset()/setValue do react-hook-form escrevem direto em `select.value`, sem evento:
  // o setter da instância avisa o menu. E o foco (erro de validação) vai para o botão.
  const setNative = useCallback(
    (el: HTMLSelectElement | null) => {
      nativeRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
      if (!el || !valueDescriptor || Object.prototype.hasOwnProperty.call(el, "value")) return;
      Object.defineProperty(el, "value", {
        configurable: true,
        get: () => valueDescriptor.get!.call(el),
        set: (v: string) => {
          valueDescriptor.set!.call(el, v);
          queueMicrotask(sync);
        },
      });
      el.focus = (opts?: FocusOptions) => buttonRef.current?.focus(opts);
    },
    [ref, sync]
  );

  useLayoutEffect(() => {
    if (!controlled) sync();
  }, [controlled, sync, options]);

  function pick(next: string) {
    const el = nativeRef.current;
    if (!el) return;
    valueDescriptor?.set?.call(el, next);
    if (!controlled) setDomValue(next);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const wide = !/(^|\s)!?w-auto(\s|$)/.test(className ?? "");

  return (
    <SelectMenu
      id={id}
      value={value}
      options={options}
      onPick={pick}
      title={title}
      disabled={disabled}
      buttonRef={buttonRef}
      onClose={() => nativeRef.current?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className={wide ? "w-full min-w-0" : "inline-block"}
      triggerClassName={className}
    >
      <select
        ref={setNative}
        {...props}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      >
        {children}
      </select>
    </SelectMenu>
  );
});
