import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export function Chip({
  tone = 'neutral',
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<'span'> & {
  tone?: 'neutral' | 'accent';
}) {
  return (
    <span className={cn('chip', tone === 'accent' && 'chip-accent', className)} {...rest}>
      {children}
    </span>
  );
}
