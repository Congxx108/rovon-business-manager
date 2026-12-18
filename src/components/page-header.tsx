import { Plus } from "lucide-react";
import { Button } from "@/components/ui";

type PageHeaderProps = {
  title: string;
  description?: string;
  meta?: React.ReactNode;
  actionHref?: string;
  actionLabel?: string;
  secondaryActionHref?: string;
  secondaryActionLabel?: string;
  actions?: React.ReactNode;
};

export function PageHeader({ title, description, meta, actionHref, actionLabel, secondaryActionHref, secondaryActionLabel, actions }: PageHeaderProps) {
  return (
    <div className="page-header mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-[24rem]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[26px]">{title}</h1>
          {meta}
        </div>
        {description ? <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{description}</p> : null}
      </div>
      {actions || (secondaryActionHref && secondaryActionLabel) || (actionHref && actionLabel) ? <div className="flex max-w-full flex-wrap gap-2">
        {actions}
        {secondaryActionHref && secondaryActionLabel ? (
          <Button href={secondaryActionHref} variant="secondary">{secondaryActionLabel}</Button>
        ) : null}
        {actionHref && actionLabel ? (
          <Button href={actionHref}><Plus aria-hidden className="mr-1.5 size-4" />{actionLabel}</Button>
        ) : null}
      </div> : null}
    </div>
  );
}
