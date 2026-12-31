import { useGetMyEventTemplatesQuery } from '@/api/event-template';
import { SportIcon } from '@/components/sport-icon/sport-icon';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { m } from '@/paraglide/messages';
import { useState } from 'react';

import { EventDraftContent } from '@openathlete/shared';

import { contentOf } from './draft-content';

/**
 * Picks a template to start a draft from. Not the calendar's own dialog,
 * which puts the template straight into the athlete's calendar.
 */
export function DraftTemplateDialog({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (content: EventDraftContent) => void;
}) {
  const [search, setSearch] = useState('');
  const { data: templates, isPending } = useGetMyEventTemplatesQuery();
  const wanted = search.trim().toLocaleLowerCase();
  const shown = (templates ?? []).filter(({ event }) =>
    event?.name.toLocaleLowerCase().includes(wanted),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-draft-templates>
        <DialogHeader>
          <DialogTitle>{m.set_a_template()}</DialogTitle>
          <DialogDescription>{m.draft_template_hint()}</DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={m.search_templates()}
          aria-label={m.search_templates()}
          className="max-md:h-11"
        />
        <div className="max-h-96 divide-y overflow-y-auto rounded-xl border">
          {isPending && <Skeleton className="h-24 w-full" />}
          {!isPending && shown.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {m.draft_template_none()}
            </p>
          )}
          {shown.map(({ eventTemplateId, event }) => {
            const content = event && contentOf(event);
            if (!content) return null;
            return (
              <button
                key={eventTemplateId}
                type="button"
                onClick={() => onPick(content)}
                className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
              >
                {'sport' in content && (
                  <SportIcon sport={content.sport} decorative />
                )}
                <span className="truncate font-medium">{content.name}</span>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
