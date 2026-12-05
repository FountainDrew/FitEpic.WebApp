import { Component, computed, inject, input } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

import { notesExtractionStatus } from '../../../core/workouts/notes-weight-extraction';
import { InfoDialog, InfoDialogData } from '../../dashboard/info-dialog/info-dialog';

const PENDING_MESSAGE =
  'We’re reading the notes on this workout to work out the weight lifted for each exercise. ' +
  'This usually takes a few seconds, and the result will appear here on its own.';

const APPLIED_FOOTER =
  'These weights count toward weight lifted and appear in the exercise logs. ' +
  'To change them, edit the notes or enter a weight for the exercise.';

/**
 * Small "AI" badge for weights the server reads out of a completed workout's
 * notes (see `core/workouts/notes-weight-extraction.ts`).
 *
 * A button, shown only while the extraction is `Pending` (pulsing) or
 * `Applied`. Clicking it opens a dialog saying what is happening or, once
 * applied, what was counted and why. Every other status — including ones this
 * build doesn't know — renders nothing.
 *
 * Clicks and key presses don't bubble, so the badge can sit inside a clickable
 * card without also triggering the card.
 */
@Component({
  selector: 'app-notes-ai-badge',
  imports: [MatIconModule],
  template: `
    @if (state(); as s) {
      <button
        type="button"
        class="ai-badge"
        [class.is-pending]="s === 'Pending'"
        [attr.aria-label]="
          s === 'Pending' ? 'AI is calculating weight from the notes' : 'Weight counted from the notes by AI'
        "
        (click)="open($event)"
        (keydown)="$event.stopPropagation()"
      >
        <mat-icon aria-hidden="true">auto_awesome</mat-icon>
        <span>AI</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }

    .ai-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 8px 2px 6px;
      border: 0;
      border-radius: 999px;
      font: inherit;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      line-height: 16px;
      color: var(--fe-primary);
      background: color-mix(in srgb, var(--fe-primary) 14%, transparent);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--fe-primary) 30%, transparent);

      mat-icon {
        width: 13px;
        height: 13px;
        font-size: 13px;
      }
    }

    button.ai-badge {
      cursor: pointer;

      &:hover {
        background: color-mix(in srgb, var(--fe-primary) 24%, transparent);
      }

      &:focus-visible {
        outline: 2px solid var(--fe-primary);
        outline-offset: 2px;
      }
    }

    .ai-badge.is-pending {
      animation: ai-badge-pulse 1.4s ease-in-out infinite;
    }

    @keyframes ai-badge-pulse {
      50% {
        opacity: 0.45;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .ai-badge.is-pending {
        animation: none;
      }
    }
  `,
})
export class NotesAiBadge {
  private readonly dialog = inject(MatDialog);

  /** Raw `notesWeightExtractionStatus` from the API. */
  readonly status = input<unknown>(undefined);
  /** `notesWeightExtractionExplanation`; only present when `Applied`. */
  readonly explanation = input<string | null | undefined>(undefined);

  protected readonly state = computed<'Pending' | 'Applied' | null>(() => {
    const s = notesExtractionStatus(this.status());
    return s === 'Pending' || s === 'Applied' ? s : null;
  });

  protected open(event: Event): void {
    event.stopPropagation();
    const s = this.state();
    if (!s) return;
    const explanation = this.explanation()?.trim();
    const data: InfoDialogData =
      s === 'Pending'
        ? { title: 'Calculating weight from notes', body: PENDING_MESSAGE }
        : {
            title: 'Weight counted from notes',
            body: explanation ? `${explanation}\n\n${APPLIED_FOOTER}` : APPLIED_FOOTER,
          };
    this.dialog.open<InfoDialog, InfoDialogData>(InfoDialog, {
      data,
      autoFocus: 'dialog',
      restoreFocus: true,
      panelClass: 'fe-info-dialog',
      width: 'min(400px, calc(100vw - 32px))',
    });
  }
}
