import {
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { CdkDropListGroup } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorCode } from '../../core/api/error-code';
import { DashboardWorkoutCardResponse } from '../../core/api/generated/models/dashboard-workout-card-response';
import { ScheduledWorkoutResponse } from '../../core/api/generated/models/scheduled-workout-response';
import { WorkoutResponse } from '../../core/api/generated/models/workout-response';
import { addDaysIso, isIsoDate, isoDateRange, todayIso } from '../../core/dates/iso-date';
import { showGymError } from '../../core/gyms/gym-error-messages';
import { canProgramWorkouts } from '../../core/gyms/gym-role';
import { GymRoleService } from '../../core/gyms/gym-role.service';
import { GymsService } from '../../core/gyms/gyms.service';
import { ProfileService } from '../../core/profile/profile.service';
import {
  createNotesExtractionPoller,
  isNotesExtractionPending,
} from '../../core/workouts/notes-weight-extraction';
import { WorkoutDrawer } from '../dashboard/workout-drawer/workout-drawer';
import { WorkoutDrawerService } from '../dashboard/workout-drawer/workout-drawer.service';
import {
  WorkoutLibraryDrawer,
  WorkoutLibraryDrawerData,
} from '../dashboard/workout-library-drawer/workout-library-drawer';
import {
  GymScheduleContext,
  buildGymScheduleRows,
  loadGymScheduleContext,
} from '../gyms/gym-schedule-data';
import { GymScheduleDrawer } from '../gyms/gym-schedule-drawer/gym-schedule-drawer';
import { GymScheduleDrawerService } from '../gyms/gym-schedule-drawer/gym-schedule-drawer.service';
import {
  GymScheduleStartDialog,
  GymScheduleStartDialogData,
  GymScheduleStartDialogResult,
} from '../gyms/gym-schedule-start-dialog/gym-schedule-start-dialog';
import {
  GymWorkoutLibraryDrawer,
  GymWorkoutLibraryDrawerData,
} from '../gyms/gym-workout-library-drawer/gym-workout-library-drawer';

import { BoardItem, boardItemFromCard, boardItemFromRow, compareBoardItems } from './board-item';
import { DayColumn, DayColumnAddMode, DayColumnDrop } from './day-column/day-column';
import { ProgrammingService } from './programming.service';

/** Days loaded before / after the anchor date on first paint (28 in total). */
const INITIAL_DAYS_BACK = 7;
const INITIAL_DAYS_FORWARD = 20;
/** Days added each time the user scrolls to either end of the board. */
const EXTEND_DAYS = 14;

/** Value of the scope picker for the signed-in athlete's own schedule. */
const MY_SCHEDULE = 'me';

type Edge = 'past' | 'future';

/** What one fetch of a date range produced, for whichever scope is active. */
interface BoardData {
  today: string | null;
  cards: DashboardWorkoutCardResponse[];
  scheduled: ScheduledWorkoutResponse[];
}

/**
 * The Programming board: a sideways-scrolling row of day columns, each holding
 * that day's workouts as cards that can be dragged to another day.
 *
 * It has two scopes, chosen in the header:
 *  - **My schedule** — the athlete's own scheduled workouts.
 *  - **A gym's training groups** — what is scheduled for the selected groups,
 *    for gyms where the athlete is Coach, Admin or Owner.
 *
 * Both scopes share the same window / scrolling / drag-and-drop machinery;
 * they differ only in where rows come from and which card renders them.
 */
@Component({
  selector: 'app-programming-page',
  imports: [
    FormsModule,
    CdkDropListGroup,
    CdkScrollable,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    DayColumn,
    GymScheduleDrawer,
    WorkoutDrawer,
  ],
  templateUrl: './programming-page.html',
  styleUrl: './programming-page.scss',
})
export class ProgrammingPage implements OnDestroy {
  private readonly programming = inject(ProgrammingService);
  private readonly profileService = inject(ProfileService);
  private readonly gymsService = inject(GymsService);
  private readonly roleService = inject(GymRoleService);
  private readonly workoutDrawerService = inject(WorkoutDrawerService);
  private readonly gymDrawerService = inject(GymScheduleDrawerService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly pastSentinel = viewChild<ElementRef<HTMLElement>>('pastSentinel');
  private readonly futureSentinel = viewChild<ElementRef<HTMLElement>>('futureSentinel');
  private edgeObserver?: IntersectionObserver;

  /**
   * Re-fetches (6s / 12s / 24s) while any loaded workout is still having
   * weights calculated from its notes.
   */
  private readonly extractionPoller = createNotesExtractionPoller(() => this.reloadQuietly());

  // ── Scope ─────────────────────────────────────────────────────────────────

  protected readonly mySchedule = MY_SCHEDULE;

  /** Gyms whose training groups the athlete may program: Coach, Admin or Owner. */
  protected readonly staffGyms = computed(() =>
    this.gymsService
      .gyms()
      .filter((g) => !!g.id && !g.isDeleted && canProgramWorkouts(this.roleService.forGym(g.id))),
  );

  /** Null = "My schedule"; otherwise the gym whose groups are on the board. */
  protected readonly scopeGymId = signal<string | null>(null);
  protected readonly isGymScope = computed(() => this.scopeGymId() !== null);
  /** Groups, workout library and names for the gym in scope. Null in the personal scope. */
  protected readonly gymContext = signal<GymScheduleContext | null>(null);
  protected readonly groups = computed(() => this.gymContext()?.groups ?? []);
  protected readonly selectedGroupIds = signal<string[]>([]);

  protected readonly subtitle = computed(() =>
    this.isGymScope()
      ? 'Plan your training groups’ workouts day by day. Drag a workout to move it.'
      : 'Plan your workouts day by day. Drag a workout to move it.',
  );

  // ── Board state ───────────────────────────────────────────────────────────

  /** Inclusive ISO bounds of the days currently on the board. */
  protected readonly windowStart = signal('');
  protected readonly windowEnd = signal('');
  /** Today — as the server resolves it in the athlete's timezone when it tells us. */
  protected readonly today = signal<string | null>(null);

  /** Personal-scope rows. */
  private readonly cards = signal<DashboardWorkoutCardResponse[]>([]);
  /** Gym-scope rows. */
  private readonly scheduled = signal<ScheduledWorkoutResponse[]>([]);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly extendingPast = signal(false);
  protected readonly extendingFuture = signal(false);

  /** Bumped by every full (re)load so a stale response can be dropped. */
  private loadToken = 0;

  protected readonly days = computed(() =>
    this.windowStart() ? isoDateRange(this.windowStart(), this.windowEnd()) : [],
  );

  private readonly items = computed<BoardItem[]>(() => {
    const ctx = this.gymContext();
    if (this.isGymScope()) {
      return ctx ? buildGymScheduleRows(this.scheduled(), ctx).map(boardItemFromRow) : [];
    }
    return this.cards().map(boardItemFromCard);
  });

  private readonly itemsByDate = computed(() => {
    const map = new Map<string, BoardItem[]>();
    for (const item of this.items()) {
      if (!item.id || !item.date) continue;
      const list = map.get(item.date);
      if (list) list.push(item);
      else map.set(item.date, [item]);
    }
    // Moved and added workouts arrive out of order; put each day back in the
    // standard order.
    for (const list of map.values()) list.sort(compareBoardItems);
    return map;
  });

  /** In the gym scope the board is only meaningful once at least one group is chosen. */
  protected readonly needsGroup = computed(
    () =>
      this.isGymScope() && !this.loading() && !this.error() && this.selectedGroupIds().length === 0,
  );

  /**
   * With exactly one group there is nothing to ask, so a day's add button can
   * offer "Create / Pick" directly. With several, the page first asks which
   * groups the workout is for.
   */
  protected readonly addMenu = computed(
    () => !this.isGymScope() || this.selectedGroupIds().length === 1,
  );
  protected readonly pickLabel = computed(() =>
    this.isGymScope() ? 'Pick from the gym library' : 'Pick from your library',
  );

  protected readonly skeletonColumns = [0, 1, 2, 3, 4, 5, 6];
  protected readonly skeletonCards = [0, 1];

  constructor() {
    // Any mutating drawer action (reschedule / unschedule / delete logs / edit)
    // changes what the board should show.
    this.workoutDrawerService.actionCompleted
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.reloadQuietly());
    this.gymDrawerService.actionCompleted
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.reloadQuietly());

    void this.init();
  }

  ngOnDestroy(): void {
    this.edgeObserver?.disconnect();
    this.workoutDrawerService.close();
    this.gymDrawerService.close();
  }

  protected itemsFor(date: string): BoardItem[] {
    return this.itemsByDate().get(date) ?? EMPTY_ITEMS;
  }

  // ── Start-up ──────────────────────────────────────────────────────────────

  /**
   * Restores scope and position from the URL (`?gym=&groups=&date=`), which is
   * how the board comes back to the same place after the workout editor.
   */
  private async init(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const requestedDate = params.get('date');
    const anchor = isIsoDate(requestedDate) ? requestedDate : todayIso();
    const requestedGym = params.get('gym');

    if (!requestedGym) {
      // The gym list only feeds the scope picker; don't hold the board up for it.
      void this.ensureGymsLoaded();
      await this.loadAround(anchor);
      return;
    }

    // A gym scope needs the role map before we can trust the id in the URL.
    await this.ensureGymsLoaded();
    if (!this.staffGyms().some((g) => g.id === requestedGym)) {
      await this.loadAround(anchor);
      return;
    }
    const requestedGroups = (params.get('groups') ?? '').split(',').filter(Boolean);
    await this.enterGymScope(requestedGym, requestedGroups, anchor);
  }

  private async ensureGymsLoaded(): Promise<void> {
    if (this.gymsService.gyms().length > 0) return;
    try {
      await this.gymsService.bootstrap();
    } catch {
      // No gym list just means no scope picker; the personal board still works.
    }
  }

  // ── Scope changes ─────────────────────────────────────────────────────────

  protected scopeValue(): string {
    return this.scopeGymId() ?? MY_SCHEDULE;
  }

  protected async onScopeChange(value: string): Promise<void> {
    const anchor = this.today() ?? todayIso();
    if (value === MY_SCHEDULE) {
      this.gymDrawerService.close();
      this.scopeGymId.set(null);
      this.gymContext.set(null);
      this.selectedGroupIds.set([]);
      this.syncUrl();
      await this.loadAround(anchor);
      return;
    }
    await this.enterGymScope(value, [], anchor);
  }

  /**
   * Switches the board to a gym: loads its groups and workout library, selects
   * `preferredGroupIds` (or the first group when none of them exist), then
   * loads the board around `anchor`.
   */
  private async enterGymScope(
    gymId: string,
    preferredGroupIds: string[],
    anchor: string,
  ): Promise<void> {
    const token = ++this.loadToken;
    this.edgeObserver?.disconnect();
    this.workoutDrawerService.close();
    this.scopeGymId.set(gymId);
    this.gymContext.set(null);
    this.selectedGroupIds.set([]);
    this.loading.set(true);
    this.error.set(null);

    try {
      const ctx = await loadGymScheduleContext(this.gymsService, gymId);
      if (token !== this.loadToken) return;
      this.gymContext.set(ctx);
      const known = new Set(ctx.groups.map((g) => g.id));
      const preferred = preferredGroupIds.filter((id) => known.has(id));
      const firstId = ctx.groups[0]?.id;
      this.selectedGroupIds.set(preferred.length > 0 ? preferred : firstId ? [firstId] : []);
    } catch {
      if (token !== this.loadToken) return;
      this.error.set('Could not load this gym’s training groups. Please try again.');
      this.loading.set(false);
      return;
    }

    this.syncUrl();
    await this.loadAround(anchor);
  }

  protected onGroupsChange(groupIds: string[]): void {
    const hadBoard = this.selectedGroupIds().length > 0;
    this.selectedGroupIds.set(groupIds);
    this.gymDrawerService.close();
    this.syncUrl();
    if (groupIds.length === 0) {
      this.scheduled.set([]);
    } else if (hadBoard) {
      // Same days, different groups: refresh in place and keep the scroll position.
      void this.reloadQuietly();
    } else {
      // The board wasn't on screen with no group selected, so it has no scroll
      // position or edge watchers yet. Build it from scratch.
      void this.loadAround(this.today() ?? todayIso());
    }
  }

  /** Keeps scope in the URL so a refresh, or the trip to the editor and back, lands in the same place. */
  private syncUrl(): void {
    const gymId = this.scopeGymId();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        gym: gymId,
        groups:
          gymId && this.selectedGroupIds().length > 0 ? this.selectedGroupIds().join(',') : null,
        date: null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** `/programming` URL that reopens the board in the current scope at `date`. */
  private returnUrlFor(date: string): string {
    const params = new URLSearchParams();
    const gymId = this.scopeGymId();
    if (gymId) {
      params.set('gym', gymId);
      if (this.selectedGroupIds().length > 0)
        params.set('groups', this.selectedGroupIds().join(','));
    }
    params.set('date', date);
    return `/programming?${params.toString()}`;
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  /** One fetch of `[from, to]` for whichever scope is active. */
  private async fetchWindow(from: string, to: string): Promise<BoardData> {
    const gymId = this.scopeGymId();
    if (gymId) {
      const groupIds = this.selectedGroupIds();
      const scheduled =
        groupIds.length > 0 ? await this.programming.loadGroupBoard(gymId, groupIds, from, to) : [];
      // The group endpoint doesn't echo a timezone-resolved "today".
      return { today: todayIso(), cards: [], scheduled };
    }
    const board = await this.programming.loadBoard(from, to);
    return { today: board.today, cards: board.workouts, scheduled: [] };
  }

  /** Replaces the board with a fresh window around `anchor` and scrolls to it. */
  private async loadAround(anchor: string): Promise<void> {
    const token = ++this.loadToken;
    const from = addDaysIso(anchor, -INITIAL_DAYS_BACK);
    const to = addDaysIso(anchor, INITIAL_DAYS_FORWARD);

    this.edgeObserver?.disconnect();
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.fetchWindow(from, to);
      if (token !== this.loadToken) return;
      this.windowStart.set(from);
      this.windowEnd.set(to);
      this.today.set(data.today);
      this.cards.set(data.cards);
      this.scheduled.set(data.scheduled);
      this.loading.set(false);
      this.extractionPoller.sync(this.hasPendingExtraction());
      // Columns exist only after this render; position first, then start
      // watching the edges so the initial scroll offset of 0 doesn't trigger
      // an immediate "load earlier days".
      afterNextRender(
        () => {
          this.scrollToDate(anchor, 'auto');
          this.observeEdges();
        },
        { injector: this.injector },
      );
    } catch (err) {
      if (token !== this.loadToken) return;
      if (await this.handleTimezoneRequired(err)) {
        await this.loadAround(anchor);
        return;
      }
      this.error.set(this.loadErrorMessage(err));
      this.loading.set(false);
    }
  }

  private loadErrorMessage(err: unknown): string {
    if (!this.isGymScope()) return 'Could not load your programming. Please try again.';
    const status =
      typeof err === 'object' && err && 'status' in err ? (err as { status: number }).status : 0;
    return status === 403
      ? 'You do not have permission to program for this gym.'
      : 'Could not load the schedule for these training groups. Please try again.';
  }

  protected retry(): void {
    const anchor = this.today() ?? todayIso();
    const gymId = this.scopeGymId();
    if (gymId && !this.gymContext()) {
      void this.enterGymScope(gymId, [], anchor);
    } else {
      void this.loadAround(anchor);
    }
  }

  /**
   * Reloads every day on the board in place: no skeleton, scroll position
   * untouched, and an open personal drawer is swapped to its fresh card.
   * Resolves to whether any workout is still waiting on notes extraction.
   */
  private async reloadQuietly(): Promise<boolean> {
    const from = this.windowStart();
    const to = this.windowEnd();
    if (!from) return false;
    const token = this.loadToken;
    const gymId = this.scopeGymId();
    const groupKey = this.selectedGroupIds().join(',');
    try {
      const data = await this.fetchWindow(from, to);
      // Drop the response if the window, scope or group selection moved on meanwhile.
      const stale =
        token !== this.loadToken ||
        from !== this.windowStart() ||
        to !== this.windowEnd() ||
        gymId !== this.scopeGymId() ||
        groupKey !== this.selectedGroupIds().join(',');
      if (stale) return this.hasPendingExtraction();
      this.today.set(data.today);
      this.cards.set(data.cards);
      this.scheduled.set(data.scheduled);
      this.workoutDrawerService.refresh(data.cards);
    } catch (err) {
      showGymError(this.snackBar, err, 'Could not refresh the board.');
    }
    const pending = this.hasPendingExtraction();
    this.extractionPoller.sync(pending);
    return pending;
  }

  private hasPendingExtraction(): boolean {
    return this.cards().some((c) => isNotesExtractionPending(c));
  }

  private async handleTimezoneRequired(err: unknown): Promise<boolean> {
    if (getWebAppErrorCode(err) !== 'PROFILE_TIMEZONE_REQUIRED') return false;
    try {
      const profile = await this.profileService.ensureTimezone();
      if (profile.timezone) return true;
    } catch {
      // fall through
    }
    await this.router.navigate(['/settings'], {
      queryParams: { reason: 'timezone-required', returnUrl: '/programming' },
    });
    return false;
  }

  // ── Extending the board at either end ─────────────────────────────────────

  private observeEdges(): void {
    this.edgeObserver?.disconnect();
    const root = this.scroller()?.nativeElement;
    const past = this.pastSentinel()?.nativeElement;
    const future = this.futureSentinel()?.nativeElement;
    if (!root || !past || !future) return;

    this.edgeObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          void this.extend(entry.target === past ? 'past' : 'future');
        }
      },
      // Start loading a couple of columns before the edge is actually reached.
      { root, rootMargin: '0px 600px' },
    );
    this.edgeObserver.observe(past);
    this.edgeObserver.observe(future);
  }

  private async extend(edge: Edge): Promise<void> {
    const busy = edge === 'past' ? this.extendingPast : this.extendingFuture;
    if (busy() || this.loading()) return;

    const token = this.loadToken;
    const from =
      edge === 'past'
        ? addDaysIso(this.windowStart(), -EXTEND_DAYS)
        : addDaysIso(this.windowEnd(), 1);
    const to =
      edge === 'past'
        ? addDaysIso(this.windowStart(), -1)
        : addDaysIso(this.windowEnd(), EXTEND_DAYS);

    busy.set(true);
    try {
      const data = await this.fetchWindow(from, to);
      if (token !== this.loadToken) return;

      const scroller = this.scroller()?.nativeElement;
      const widthBefore = scroller?.scrollWidth ?? 0;
      const leftBefore = scroller?.scrollLeft ?? 0;

      if (edge === 'past') this.windowStart.set(from);
      else this.windowEnd.set(to);
      this.cards.update((prev) => [...prev, ...data.cards]);
      this.scheduled.update((prev) => [...prev, ...data.scheduled]);
      this.extractionPoller.sync(this.hasPendingExtraction());

      afterNextRender(
        () => {
          // New columns on the left push everything right; shift the scroll
          // offset by the same amount so the days in view stay put.
          if (edge === 'past' && scroller) {
            scroller.scrollLeft = leftBefore + (scroller.scrollWidth - widthBefore);
          }
          this.rearmEdge(edge);
        },
        { injector: this.injector },
      );
    } catch (err) {
      if (token !== this.loadToken) return;
      showGymError(
        this.snackBar,
        err,
        edge === 'past' ? 'Could not load earlier days.' : 'Could not load later days.',
      );
    } finally {
      busy.set(false);
    }
  }

  /**
   * An IntersectionObserver only reports changes. If the sentinel is still in
   * range after an extension (a very wide screen), re-observing it produces a
   * fresh report and the board keeps filling.
   */
  private rearmEdge(edge: Edge): void {
    const el = (edge === 'past' ? this.pastSentinel() : this.futureSentinel())?.nativeElement;
    if (!el || !this.edgeObserver) return;
    this.edgeObserver.unobserve(el);
    this.edgeObserver.observe(el);
  }

  // ── Moving a workout to another day ───────────────────────────────────────

  /**
   * A workout was dropped on a different day. It moves at once; the server
   * call follows, and it goes back if the server refuses.
   */
  protected async onCardDropped({ item, date }: DayColumnDrop): Promise<void> {
    const previousDate = item.date;
    if (!item.id || !previousDate || previousDate === date) return;

    this.setItemDate(item.id, date);
    try {
      await this.programming.move(item.id, date);
    } catch (err) {
      this.setItemDate(item.id, previousDate);
      const code = getWebAppErrorCode(err);
      if (code === 'FORBIDDEN' || code === 'NOT_FOUND') {
        // The board is out of date (e.g. the workout was completed or
        // unscheduled elsewhere). Say so and bring it back in line.
        this.snackBar.open(
          code === 'FORBIDDEN'
            ? 'This workout can no longer be moved.'
            : 'This workout is no longer on the schedule.',
          'Dismiss',
          { duration: 4000 },
        );
        void this.reloadQuietly();
      } else {
        showGymError(this.snackBar, err, 'Could not move the workout. It was put back.');
      }
    }
  }

  private setItemDate(id: string, date: string): void {
    if (this.isGymScope()) {
      this.scheduled.update((rows) =>
        rows.map((s) => (s.id === id ? { ...s, scheduledDate: date } : s)),
      );
      // The gym drawer holds a snapshot of the row; close it rather than show the old date.
      if (this.gymDrawerService.row()?.scheduled.id === id) this.gymDrawerService.close();
    } else {
      this.cards.update((cards) =>
        cards.map((c) => (c.id === id ? { ...c, scheduledDate: date } : c)),
      );
      this.workoutDrawerService.refresh(this.cards());
    }
  }

  // ── Adding a workout to a day ─────────────────────────────────────────────

  /**
   * The standard two ways to put a workout on a day: author a new one in the
   * workout editor (which schedules it on save and comes back here), or pick
   * an existing one from the library.
   */
  protected async onAddRequested(date: string, mode: DayColumnAddMode): Promise<void> {
    if (this.isGymScope()) {
      await this.addForGroups(date, mode);
      return;
    }

    if (mode === 'create') {
      await this.router.navigate(['/workouts/new'], {
        queryParams: { scheduleDate: date, returnUrl: this.returnUrlFor(date) },
      });
      return;
    }

    const picked = await this.dialog
      .open<WorkoutLibraryDrawer, WorkoutLibraryDrawerData, WorkoutResponse | undefined>(
        WorkoutLibraryDrawer,
        {
          data: { scheduledDate: date },
          panelClass: ['fe-dialog', 'fe-slideout'],
          position: { right: '0', top: '0' },
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .toPromise();
    if (!picked?.id) return;

    try {
      const card = await this.programming.schedule(picked.id, date);
      if (!this.isGymScope() && this.isOnBoard(date)) {
        this.cards.update((cards) => [...cards.filter((c) => c.id !== card.id), card]);
      }
      this.snackBar.open('Workout scheduled.', 'Dismiss', { duration: 2500 });
    } catch (err) {
      showGymError(this.snackBar, err, 'Could not schedule the workout.');
    }
  }

  /**
   * Gym-scope add. With one group selected the column's menu already chose
   * create-or-pick; otherwise the gym's standard start dialog asks which
   * groups (and how) first, exactly as the gym Schedule tab does.
   */
  private async addForGroups(date: string, mode: DayColumnAddMode): Promise<void> {
    const ctx = this.gymContext();
    if (!ctx) return;

    let groupIds = this.selectedGroupIds();
    let scheduledDate = date;
    if (mode === 'ask' || groupIds.length !== 1) {
      const result = await this.dialog
        .open<
          GymScheduleStartDialog,
          GymScheduleStartDialogData,
          GymScheduleStartDialogResult | undefined
        >(GymScheduleStartDialog, {
          data: { groups: ctx.groups, initialGroupIds: groupIds, initialDate: date },
          width: '460px',
          autoFocus: 'first-tabbable',
        })
        .afterClosed()
        .toPromise();
      if (!result) return;
      mode = result.mode;
      groupIds = result.trainingGroupIds;
      scheduledDate = result.scheduledDate;
    }
    if (groupIds.length === 0) return;

    if (mode === 'create') {
      await this.router.navigate(['/workouts/new'], {
        queryParams: {
          gymId: ctx.gymId,
          scheduleGroupId: groupIds,
          scheduleDate: scheduledDate,
          returnUrl: this.returnUrlFor(scheduledDate),
        },
      });
      return;
    }

    const liveWorkouts = [...ctx.workoutsById.values()].filter(
      (w) => !w.isDeleted && !w.isArchived,
    );
    const picked = await this.dialog
      .open<GymWorkoutLibraryDrawer, GymWorkoutLibraryDrawerData, WorkoutResponse | undefined>(
        GymWorkoutLibraryDrawer,
        {
          data: { workouts: liveWorkouts, scheduledDate, groupCount: groupIds.length },
          panelClass: ['fe-dialog', 'fe-slideout'],
          position: { right: '0', top: '0' },
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .toPromise();
    if (!picked?.id) return;

    // One row per group. A failure for one group shouldn't stop the others.
    const results = await Promise.allSettled(
      groupIds.map((groupId) =>
        this.programming.scheduleForGroup(ctx.gymId, groupId, picked.id!, scheduledDate),
      ),
    );
    const created = results
      .filter(
        (r): r is PromiseFulfilledResult<ScheduledWorkoutResponse> => r.status === 'fulfilled',
      )
      .map((r) => r.value);

    // Show the new rows straight away, for groups and days that are on the board.
    if (this.scopeGymId() === ctx.gymId && this.isOnBoard(scheduledDate)) {
      const shown = new Set(this.selectedGroupIds());
      const visible = created.filter((s) => !!s.trainingGroupId && shown.has(s.trainingGroupId));
      if (visible.length > 0) this.scheduled.update((rows) => [...rows, ...visible]);
    }

    const total = groupIds.length;
    if (created.length === total) {
      this.snackBar.open(
        total === 1 ? 'Workout scheduled.' : `Workout scheduled for ${total} groups.`,
        'Dismiss',
        { duration: 2500 },
      );
    } else if (created.length === 0) {
      const firstFailure = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      showGymError(this.snackBar, firstFailure.reason, 'Could not schedule the workout.');
    } else {
      this.snackBar.open(
        `Scheduled for ${created.length} of ${total} groups. The rest failed.`,
        'Dismiss',
        { duration: 4000 },
      );
    }
  }

  private isOnBoard(date: string): boolean {
    return date >= this.windowStart() && date <= this.windowEnd();
  }

  // ── Navigation ────────────────────────────────────────────────────────────

  protected goToToday(): void {
    const today = this.today() ?? todayIso();
    if (this.isOnBoard(today)) {
      this.scrollToDate(today, 'smooth');
    } else {
      void this.loadAround(today);
    }
  }

  /** Scrolls the board so the column for `date` sits at its left edge. */
  private scrollToDate(date: string, behavior: ScrollBehavior): void {
    const scroller = this.scroller()?.nativeElement;
    const column = scroller?.querySelector<HTMLElement>(`[data-date="${date}"]`);
    if (!scroller || !column) return;
    const left = column.offsetLeft - scroller.offsetLeft;
    scroller.scrollTo({ left: Math.max(0, left - BOARD_INSET_PX), behavior });
  }
}

const EMPTY_ITEMS: BoardItem[] = [];
/** Matches the board's horizontal padding so a scrolled-to column isn't flush with the edge. */
const BOARD_INSET_PX = 4;
