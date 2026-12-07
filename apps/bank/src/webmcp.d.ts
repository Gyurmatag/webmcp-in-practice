import 'react';

// Declarative WebMCP attributes on forms and inputs.
declare module 'react' {
  interface FormHTMLAttributes<T> {
    toolname?: string;
    tooldescription?: string;
    toolautosubmit?: boolean | '';
  }
  interface HTMLAttributes<T> {
    toolparamdescription?: string;
  }
}
