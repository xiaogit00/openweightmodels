import { cn } from '@/lib/utils';

export type ProvenanceTag = 'PASTED' | 'IMPORTED';

/**
 * The tag that follows an author-supplied Response. It replaces the retired
 * BASE badge; a platform-generated Model never carries one.
 */
export function ProvenanceTagMark({
  label,
  className,
}: {
  label: ProvenanceTag;
  className?: string;
}) {
  return (
    <span
      data-provenance-tag={label.toLowerCase()}
      title="Author-supplied output"
      className={cn(
        'inline-flex flex-none items-center rounded-[var(--r)] border border-accent-700 px-[5px] py-1 text-[9px] font-semibold leading-none tracking-[0.08em] text-accent-200',
        className,
      )}
    >
      {label}
    </span>
  );
}
