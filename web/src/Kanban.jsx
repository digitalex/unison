import { Fragment, memo, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, GitPullRequest, GripVertical, MessageSquare, Plus } from "lucide-react";
import { blockerLabel, blockerTitle, blockersOf, groupOf, itemNum, meta, name, prLabel } from "./backlogFormat.js";
import { isPausedExpanded } from "./backlogPaused.js";
import { isDoneRecurringExpanded, partitionDoneItems } from "./doneRecurring.js";
import { RecurringMarker } from "./Recurring.jsx";
import Button from "./ui/Button.jsx";
import WaitingChip from "./WaitingChip.jsx";

// The backlog as a board (#293): Backlog (open), In progress and Done
// columns of cards. The same items and actions as the list: cards open the
// item dialog, open cards can be claimed, and queued cards reorder within
// their column (the list's useReorder, passed in as reorder). Paused items
// sit in a collapsible Paused sub-section at the top of Backlog (#468), and
// reorder among themselves there. Done shows the last DONE_RECENT closed
// regular items unless expanded, followed by a collapsible Done (recurring)
// sub-section for grouped routine runs (#415).
const DONE_RECENT = 10;
const EMPTY_WAITING = new Map();

export default function Kanban({ groups, done, sort = "priority", pending, sectionLabel = "Backlog", isFiltering = false, participants, me, repos, run, reorder, canReorder = true, hintId, created, waiting = EMPTY_WAITING, onOpen, onAdd }) {
  const [allDone, setAllDone] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [pausedOpen, setPausedOpen] = useState(false);
  const paused = groups.paused || [];
  const pausedExpanded = isPausedExpanded(pausedOpen, isFiltering);
  const [expandedSchedules, setExpandedSchedules] = useState({});
  const { regularDone, recurringDone, recurringGroups } = useMemo(() => partitionDoneItems(done, sort), [done, sort]);
  const shownDone = isFiltering || allDone ? regularDone : regularDone.slice(0, DONE_RECENT);
  const showRecurringSection = recurringGroups.length > 0;
  const recurringExpanded = isDoneRecurringExpanded(recurringOpen, isFiltering);
  const toggleSchedule = (scheduleId) => setExpandedSchedules((prev) => ({ ...prev, [scheduleId]: !prev[scheduleId] }));

  const renderCard = (status, it, list, extra = {}) => (
    <KanbanCard
      key={it.id}
      item={it}
      list={list}
      highlight={created === it.id}
      participants={participants}
      me={me}
      repos={repos}
      waitingTodos={waiting.get(it.id)}
      run={run}
      canReorder={canReorder}
      group={status}
      dragClass={reorder.classesFor(it).join(" ")}
      lifted={reorder.isLifted(it)}
      onReorderPointerDown={reorder.pointerDown}
      onReorderKeyDown={reorder.keyDown}
      hintId={hintId}
      onOpen={onOpen}
      {...extra}
    />
  );
  const cards = (status, list) => reorder.arrange(status, list).map((it) => renderCard(status, it, list));

  return (
    <div className="kanban">
      <Column status="open" label={sectionLabel} count={groups.open.length} add={!isFiltering ? <AddCard onAdd={onAdd} /> : null}>
        {paused.length > 0 && (
          <div className={groups.open.length > 0 || pending.length > 0 ? "kanban-paused has-next" : "kanban-paused"}>
            <button
              type="button"
              className="kanban-paused-head"
              aria-expanded={pausedExpanded}
              onClick={() => setPausedOpen((v) => !v)}
            >
              {pausedExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              <span>Paused</span>
              <span className="count">{paused.length}</span>
            </button>
            {pausedExpanded && <div className="kanban-paused-list">{cards("paused", paused)}</div>}
          </div>
        )}
        {cards("open", groups.open)}
        {pending.map((x) => (
          <PendingCard key={x.id} title={x.title} assigneeId={x.assignee_id} participants={participants} />
        ))}
        {groups.open.length === 0 && pending.length === 0 && paused.length === 0 && (
          <p className="kanban-empty">{isFiltering ? "No matching items." : "Nothing queued."}</p>
        )}
      </Column>
      <Column status="in_progress" label="In progress" count={groups.in_progress.length}>
        {cards("in_progress", groups.in_progress)}
        {groups.in_progress.length === 0 && (
          <p className="kanban-empty">{isFiltering ? "No matching items." : "Nobody is working on anything."}</p>
        )}
      </Column>
      <Column status="done" label="Done" count={regularDone.length}>
        {cards("done", shownDone)}
        {shownDone.length === 0 && !showRecurringSection && isFiltering && <p className="kanban-empty">No matching items.</p>}
        {!isFiltering && regularDone.length > DONE_RECENT && (
          <Button variant="ghost" className="kanban-more" aria-expanded={allDone} onClick={() => setAllDone(!allDone)}>
            {allDone ? "Show recent" : `Show all ${regularDone.length}`}
          </Button>
        )}
        {showRecurringSection && (
          <div className="kanban-done-recurring">
            <button
              type="button"
              className="kanban-done-recurring-head"
              aria-expanded={recurringExpanded}
              onClick={() => setRecurringOpen((v) => !v)}
            >
              {recurringExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              <span>Done (routines)</span>
              <span className="count">{recurringDone.length}</span>
            </button>
            {recurringExpanded && (
              <div className="kanban-done-recurring-list">
                {recurringGroups.map((g) => {
                  const isOpen = isFiltering || Boolean(expandedSchedules[g.scheduleId]);
                  return (
                    <Fragment key={g.scheduleId}>
                      {renderCard("done_recurring", g.latest, recurringDone, {
                        earlierCount: g.earlier.length,
                        earlierExpanded: isOpen,
                        onToggleEarlier: g.earlier.length > 0 ? () => toggleSchedule(g.scheduleId) : null,
                      })}
                      {isOpen &&
                        g.earlier.map((earlierItem) =>
                          renderCard("done_recurring", earlierItem, recurringDone, {
                            extraClass: "item-earlier",
                          }),
                        )}
                    </Fragment>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Column>
    </div>
  );
}

function Column({ status, label, count, add, children }) {
  return (
    <section className="kanban-col" aria-label={label}>
      <h3 className="kanban-col-head">
        <span className={`status ${status}`} />
        {label}
        <span className="count">{count}</span>
      </h3>
      <div className="kanban-col-body">
        {children}
        {add}
      </div>
    </section>
  );
}

// AddCard adds an item to the bottom of Backlog by title: Enter adds it and
// keeps the box open for the next one, Escape (or an empty blur) closes it.
function AddCard({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  if (!open) {
    return (
      <Button variant="ghost" className="kanban-add" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        <span className="label">Add item</span>
      </Button>
    );
  }
  const close = () => {
    setTitle("");
    setOpen(false);
  };
  return (
    <form
      className="kanban-add-form"
      onSubmit={(e) => {
        e.preventDefault();
        const t = title.trim();
        if (!t) return;
        onAdd({ title: t, body: "" });
        setTitle("");
      }}
    >
      <textarea
        className="control kanban-add-title"
        aria-label="New item title"
        placeholder="Title, then Enter"
        rows={2}
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.form.requestSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
        onBlur={() => !title.trim() && close()}
      />
      <span className="kanban-add-actions">
        <Button variant="primary" size="small" type="submit" disabled={!title.trim()}>
          Add
        </Button>
        <Button variant="ghost" size="small" type="button" onMouseDown={(e) => e.preventDefault()} onClick={close}>
          Cancel
        </Button>
      </span>
    </form>
  );
}

function PendingCard({ title, assigneeId, participants }) {
  return (
    <div className="kcard item-pending" aria-busy="true">
      <div className="kcard-top">
        <span className="item-id">#…</span>
        <span className="meta">adding…</span>
      </div>
      <span className="kcard-title">{title}</span>
      {assigneeId > 0 && (
        <div className="kcard-foot">
          <span className="chip">{name(participants, assigneeId)}</span>
        </div>
      )}
    </div>
  );
}

const KanbanCard = memo(function KanbanCard({
  item,
  list,
  highlight,
  participants,
  me,
  repos,
  waitingTodos,
  run,
  canReorder = true,
  group,
  dragClass,
  extraClass,
  lifted,
  onReorderPointerDown,
  onReorderKeyDown,
  hintId,
  onOpen,
  earlierCount = 0,
  earlierExpanded = false,
  onToggleEarlier = null,
}) {
  const num = itemNum(item);
  const queued = item.status !== "done";
  const blockers = blockersOf(item);
  const canClaim = item.status === "open" && blockers.length === 0 && me && (!item.assignee_id || item.assignee_id === me.id);
  const canResume = item.status === "paused" && Boolean(me);
  const classes = ["item", "kcard", item.status];
  if (dragClass) classes.push(dragClass);
  if (extraClass) classes.push(extraClass);
  if (highlight) classes.push("item-created");
  const open = (e) => {
    // Focus the title so closing the dialog returns focus to this card.
    e.currentTarget.querySelector(".kcard-title").focus();
    onOpen(num);
  };
  return (
    <article
      className={classes.join(" ")}
      id={`item-${item.id}`}
      data-id={item.id}
      data-status={item.status}
      data-group={group || groupOf(item)}
      onClick={open}
      onPointerDown={canReorder ? (e) => onReorderPointerDown(e, item, false) : undefined}
    >
      <div className="kcard-top">
        {queued && (
          <span className="rank kcard-rank">
            {canReorder && (
              <button
                type="button"
                className="kcard-grip"
                data-grip={item.id}
                aria-label={`Reorder #${num} ${item.title}`}
                aria-describedby={hintId}
                aria-pressed={lifted}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onReorderPointerDown(e, item, true);
                }}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => onReorderKeyDown(e, item, list)}
              >
                <GripVertical aria-hidden="true" />
              </button>
            )}
            <span className="rank-number" title={`Priority ${item.position}`}>
              {item.position}.
            </span>
          </span>
        )}
        <span className="item-id">#{num}</span>
        <RecurringMarker item={item} />
        {item.status === "paused" && <span className="chip status-chip-paused">Paused</span>}
        <span className="meta">{meta(item)}</span>
      </div>
      <button type="button" className="row-title kcard-title" aria-haspopup="dialog">
        {item.title}
      </button>
      <div className="kcard-foot">
        <span className="kcard-people">
          <span className="kcard-reporter" title="Added by">
            by {name(participants, item.created_by)}
          </span>
          {item.assignee_id && <span className="chip">{name(participants, item.assignee_id)}</span>}
        </span>
        <span className="kcard-counts">
          {earlierCount > 0 && onToggleEarlier && (
            <button
              type="button"
              className="chip earlier-runs-toggle"
              aria-expanded={earlierExpanded}
              onClick={(e) => {
                e.stopPropagation();
                onToggleEarlier();
              }}
            >
              {earlierExpanded ? `Hide ${earlierCount} earlier` : `+${earlierCount} earlier`}
            </button>
          )}
          {blockers.length > 0 && (
            <span className="chip blocker-chip" title={blockerTitle(blockers)}>
              {blockerLabel(blockers)}
            </span>
          )}
          {queued && waitingTodos?.length > 0 && <WaitingChip todos={waitingTodos} participants={participants} meId={me?.id} />}
          {item.prs.map((pr) => (
            <a key={pr.id} className="chip pr-chip" href={pr.url} target="_blank" rel="noopener noreferrer" title={pr.url} onClick={(e) => e.stopPropagation()}>
              <GitPullRequest aria-hidden="true" />
              {prLabel(pr.url, repos)}
            </a>
          ))}
          {item.comment_count > 0 && (
            <span className="comment-count" title={`${item.comment_count} message${item.comment_count === 1 ? "" : "s"}`}>
              <MessageSquare aria-hidden="true" />
              {item.comment_count}
            </span>
          )}
        </span>
        {(canClaim || canResume) && (
          <span className="kcard-actions" onClick={(e) => e.stopPropagation()}>
            {canClaim ? (
              <Button size="small" title={item.assignee_id ? "Start working on this item" : "Assign to me and start working"} onClick={() => run("POST", `/backlog/${num}/start`)}>
                Claim
              </Button>
            ) : (
              <Button size="small" title="Resume this item back to open" onClick={() => run("POST", `/backlog/${num}/resume`)}>
                Resume
              </Button>
            )}
          </span>
        )}
      </div>
    </article>
  );
});
