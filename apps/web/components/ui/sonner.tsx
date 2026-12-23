'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        classNames: {
          toast: 'rounded-xl border border-border font-sans shadow-lg',
          title: 'font-semibold',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
