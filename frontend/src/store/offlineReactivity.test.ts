import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useBoardStore, LOCAL_STORAGE_OUTBOX_KEY } from './boardStore.ts';
import { JiraIssue, BoardColumn } from '../types/jira.ts';
import {
  splitIssuesByBacklog,
  filterIssues,
  filterIssuesForColumn,
  getActiveBoardColumns,
  splitReadyIssues,
  getTomorrowIsoDate,
  isIssueActive,
  isIssueOverdue,
  isIssueExpedited,
} from '../utils/boardUtils.ts';
import {
  registerServiceWorker,
  checkForPwaUpdate,
  resetPwaStateForTests,
} from '../utils/pwa.ts';

const testColumns: BoardColumn[] = [
  { id: 'col-backlog', name: 'Backlog', category: 'todo', status_ids: ['10'] },
  { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['11'] },
  { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['12'] },
  { id: 'col-done', name: 'Done', category: 'done', status_ids: ['13'] },
];

const backlogIssue: JiraIssue = {
  id: '201',
  key: 'PROJ-201',
  summary: 'Offline Reactivity Issue',
  status: { id: '10', name: 'Backlog', category: 'todo' },
  assignee: { accountId: 'usr-jacek', displayName: 'Jacek Marchwicki' },
  priority: 'high',
  issue_type: 'task',
  start_date: '2026-10-01',
  updated_at: '2026-10-07T12:00:00Z',
};

describe('Cross-View & Filter Offline Reactivity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    useBoardStore.setState({
      issues: [backlogIssue],
      columns: testColumns,
      currentView: 'backlog',
      currentUser: 'Jacek Marchwicki',
      activeFilters: ['my', 'active', 'hide_epics'],
      activeFilter: 'my,active,hide_epics',
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
      errorMessage: null,
    });
  });

  it('marking a ticket as Done in Backlog is immediately visible on the Board while offline', async () => {
    // 1. Initial State: Ticket is in Backlog, not on the active Board
    const initialIssues = useBoardStore.getState().issues;
    const initialSplit = splitIssuesByBacklog(initialIssues, testColumns);
    expect(initialSplit.backlogIssues.length).toBe(1);
    expect(initialSplit.backlogIssues[0].key).toBe('PROJ-201');
    expect(initialSplit.boardIssues.length).toBe(0);

    // 2. Simulate complete offline network failure
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline (airplane mode)'));

    // 3. Mark the issue as "Done" while in Backlog view
    await useBoardStore.getState().transitionIssueOptimistic('PROJ-201', 'done', 'Done');

    // 4. Verify optimistic update occurred immediately (< 50ms, offline)
    const updatedStoreIssues = useBoardStore.getState().issues;
    const updatedIssue = updatedStoreIssues.find((i) => i.key === 'PROJ-201');
    expect(updatedIssue?.status.category).toBe('done');
    expect(updatedIssue?.status.name).toBe('Done');
    expect(updatedIssue?._optimisticState).toBe('pending');

    // 5. Verify the issue has moved from Backlog to the Active Board
    const updatedSplit = splitIssuesByBacklog(updatedStoreIssues, testColumns);
    expect(updatedSplit.backlogIssues.length).toBe(0);
    expect(updatedSplit.boardIssues.length).toBe(1);
    expect(updatedSplit.boardIssues[0].key).toBe('PROJ-201');

    // 6. Verify the issue satisfies all active filters: 'my', 'active', 'hide_epics'
    const filteredIssues = filterIssues(updatedSplit.boardIssues, {
      activeFilters: useBoardStore.getState().activeFilters,
      currentUser: useBoardStore.getState().currentUser,
      now: new Date('2026-10-07T12:00:00Z'),
    });
    expect(filteredIssues.length).toBe(1);
    expect(filteredIssues[0].key).toBe('PROJ-201');

    // 7. Verify the issue is placed in the "Done" column on the Board
    const activeCols = getActiveBoardColumns(testColumns);
    const doneColumn = activeCols.find((c) => c.category === 'done');
    expect(doneColumn).toBeDefined();

    const doneColumnIssues = filterIssuesForColumn(
      filteredIssues,
      doneColumn!,
      testColumns,
      2,
      new Date('2026-10-07T12:00:00Z')
    );
    expect(doneColumnIssues.length).toBe(1);
    expect(doneColumnIssues[0].key).toBe('PROJ-201');

    // 8. Switching current view to 'people'
    useBoardStore.getState().setCurrentView('people');
    expect(useBoardStore.getState().currentView).toBe('people');

    // 9. Verify offline mutation is queued in localStorage outbox
    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('transition_issue');
    expect(outbox[0].issueKey).toBe('PROJ-201');
    expect(outbox[0].payload).toEqual({ target_category: 'done', target_status: 'Done' });
    expect(useBoardStore.getState().syncStatus).toBe('offline');
    expect(useBoardStore.getState().pendingSyncCount).toBe(1);
  });

  it('creating an issue while offline preserves all fields, ranks highest, and syncs upon reconnection', async () => {
    // 1. Initial issues on board with existing ranks
    const existingIssue1: JiraIssue = {
      id: '101',
      key: 'PROJ-101',
      summary: 'Existing Card 1',
      status: { id: '11', name: 'To Do', category: 'todo' },
      rank: '0|i00005:',
      issue_type: 'task',
      priority: 'medium',
    };
    const existingIssue2: JiraIssue = {
      id: '102',
      key: 'PROJ-102',
      summary: 'Existing Card 2',
      status: { id: '11', name: 'To Do', category: 'todo' },
      rank: '0|i00008:',
      issue_type: 'task',
      priority: 'low',
    };
    useBoardStore.setState({
      issues: [existingIssue1, existingIssue2],
      columns: testColumns,
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
    });

    // 2. Offline network
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // 3. Create issue with specific status "To Do", assignee, and story points
    const created = await useBoardStore.getState().createIssueOptimistic({
      summary: 'Urgent Offline Created Task',
      issue_type: 'task',
      priority: 'highest',
      status_category: 'todo',
      status_name: 'To Do',
      status_id: 'col-todo',
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
      story_points: 5,
    });

    expect(created).not.toBeNull();
    const storeIssues = useBoardStore.getState().issues;
    expect(storeIssues.length).toBe(3);

    // Newly created issue must be at top (index 0) with rank < '0|i00005:'
    expect(storeIssues[0].key).toBe(created!.key);
    expect(storeIssues[0].summary).toBe('Urgent Offline Created Task');
    expect(storeIssues[0].status.id).toBe('col-todo');
    expect(storeIssues[0].status.name).toBe('To Do');
    expect(storeIssues[0].status.category).toBe('todo');
    expect(storeIssues[0].assignee?.displayName).toBe('Alex Lead');
    expect(storeIssues[0].assignee?.accountId).toBe('usr-alex');
    expect(storeIssues[0].rank! < '0|i00005:').toBe(true);

    // Verify it is not classified as backlog
    const split = splitIssuesByBacklog(storeIssues, testColumns);
    expect(split.boardIssues.some((i) => i.key === created!.key)).toBe(true);
    expect(split.backlogIssues.some((i) => i.key === created!.key)).toBe(false);

    // Verify outbox contains create_issue action with complete payload
    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('create_issue');
    expect(outbox[0].issueKey).toBe(created!.key);
    expect(outbox[0].payload).toMatchObject({
      summary: 'Urgent Offline Created Task',
      status_id: 'col-todo',
      status_name: 'To Do',
      status_category: 'todo',
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
    });
    expect(outbox[0].payload.rank).toBe(storeIssues[0].rank);

    // 4. Simulate reconnection & flush outbox
    const syncedRemoteIssue: JiraIssue = {
      id: '205',
      key: 'PROJ-205',
      summary: 'Urgent Offline Created Task',
      status: { id: 'col-todo', name: 'To Do', category: 'todo' },
      assignee: { accountId: 'usr-alex', displayName: 'Alex Lead' },
      priority: 'highest',
      issue_type: 'task',
      rank: storeIssues[0].rank,
      story_points: 5,
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => syncedRemoteIssue,
    } as Response);

    await useBoardStore.getState().flushOfflineQueue();

    // Outbox should be drained
    expect(useBoardStore.getState().offlineOutbox.length).toBe(0);
    expect(useBoardStore.getState().syncStatus).toBe('synced');

    // Temp issue key remapped to real PROJ-205
    const finalIssues = useBoardStore.getState().issues;
    expect(finalIssues.some((i) => i.key === created!.key)).toBe(false);
    expect(finalIssues.some((i) => i.key === 'PROJ-205')).toBe(true);
    expect(finalIssues[0].key).toBe('PROJ-205');
  });

  it('deleting task while offline is optimistically removed, queued in outbox and synced on reconnection', async () => {
    const issueToDelete: JiraIssue = {
      id: '206',
      key: 'PROJ-206',
      summary: 'Task to delete offline',
      status: { id: 'col-todo', name: 'To Do', category: 'todo' },
      priority: 'medium',
    };
    useBoardStore.setState({
      issues: [issueToDelete],
      columns: testColumns,
      offlineOutbox: [],
      syncStatus: 'synced',
    });

    // 1. Simulate offline failure
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    await useBoardStore.getState().deleteIssueOptimistic('PROJ-206');

    // Optimistically removed
    expect(useBoardStore.getState().issues.some((i) => i.key === 'PROJ-206')).toBe(false);

    // Queued in outbox
    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('delete_issue');
    expect(outbox[0].issueKey).toBe('PROJ-206');

    // 2. Reconnect and flush outbox
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'deleted', key: 'PROJ-206' }),
    } as Response);

    await useBoardStore.getState().flushOfflineQueue();

    expect(useBoardStore.getState().offlineOutbox.length).toBe(0);
    expect(useBoardStore.getState().issues.some((i) => i.key === 'PROJ-206')).toBe(false);
  });

  it('updating and unassigning assignee while offline is queued in outbox and synced', async () => {
    // 1. Setup issue on board
    const initialIssue: JiraIssue = {
      id: '101',
      key: 'PROJ-101',
      summary: 'Task to edit assignee',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: { accountId: 'usr-jacek', displayName: 'Jacek Marchwicki' },
      rank: '0|i00001:',
      issue_type: 'task',
      priority: 'medium',
    };
    useBoardStore.setState({
      issues: [initialIssue],
      columns: testColumns,
      offlineOutbox: [],
      syncStatus: 'synced',
    });

    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // 2. Change assignee to Alex Lead while offline
    await useBoardStore.getState().updateIssueOptimistic('PROJ-101', {
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
    });

    let currentIssues = useBoardStore.getState().issues;
    expect(currentIssues[0].assignee?.displayName).toBe('Alex Lead');
    expect(currentIssues[0].assignee?.accountId).toBe('usr-alex');

    let outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('update_issue');
    expect(outbox[0].payload).toEqual({
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
    });

    // 3. Unassign assignee while offline
    await useBoardStore.getState().updateIssueOptimistic('PROJ-101', {
      assignee_name: '',
      assignee_account_id: null,
    });

    currentIssues = useBoardStore.getState().issues;
    expect(currentIssues[0].assignee).toBeNull();

    outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(2);
    expect(outbox[1].action).toBe('update_issue');
    expect(outbox[1].payload).toEqual({
      assignee_name: '',
      assignee_account_id: null,
    });
  });

  it('updating start_date and due_date or clearing them while offline is queued in outbox and immediately visible', async () => {
    const issueWithDates: JiraIssue = {
      id: '301',
      key: 'PROJ-301',
      summary: 'Task with Dates',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: null,
      priority: 'medium',
      issue_type: 'task',
      start_date: '2026-10-01',
      due_date: '2026-10-15',
    };

    useBoardStore.setState({
      issues: [issueWithDates],
      offlineOutbox: [],
      syncStatus: 'synced',
    });

    // 1. Go offline
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // 2. Update both start_date and due_date
    await useBoardStore.getState().updateIssueOptimistic('PROJ-301', {
      start_date: '2026-10-10',
      due_date: '2026-10-25',
    });

    let storeIssues = useBoardStore.getState().issues;
    expect(storeIssues[0].start_date).toBe('2026-10-10');
    expect(storeIssues[0].due_date).toBe('2026-10-25');
    expect(useBoardStore.getState().syncStatus).toBe('offline');

    let outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('update_issue');
    expect(outbox[0].payload).toEqual({
      start_date: '2026-10-10',
      due_date: '2026-10-25',
    });

    // 3. Clear dates while offline
    await useBoardStore.getState().updateIssueOptimistic('PROJ-301', {
      start_date: null,
      due_date: null,
    });

    storeIssues = useBoardStore.getState().issues;
    expect(storeIssues[0].start_date).toBeNull();
    expect(storeIssues[0].due_date).toBeNull();

    outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(2);
    expect(outbox[1].action).toBe('update_issue');
    expect(outbox[1].payload).toEqual({
      start_date: null,
      due_date: null,
    });

    // 4. Reconnect to network and drain queue
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...issueWithDates,
        start_date: null,
        due_date: null,
      }),
    });

    await useBoardStore.getState().flushOfflineQueue();
    expect(useBoardStore.getState().offlineOutbox.length).toBe(0);
    expect(useBoardStore.getState().syncStatus).toBe('synced');
  });

  it('issue with recreate_after == "1d" and Active is treated as normal task in other (To Do) section while offline', async () => {
    const readyIssue: JiraIssue = {
      id: '302',
      key: 'PROJ-302',
      summary: 'Task becoming daily routine',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: null,
      priority: 'medium',
      issue_type: 'task',
      start_date: '2026-10-01',
      due_date: '2026-10-20',
      recreate_after: '1w',
    };

    useBoardStore.setState({
      issues: [readyIssue],
      columns: testColumns,
      offlineOutbox: [],
    });

    // Verify initially in "other"
    let sections = splitReadyIssues(
      useBoardStore.getState().issues,
      new Date('2026-10-07'),
      testColumns
    );
    expect(sections.other.length).toBe(1);

    // Simulate offline
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // Update recreate_after to '1d' while offline
    await useBoardStore.getState().updateIssueOptimistic('PROJ-302', {
      recreate_after: '1d',
    });

    // Remains classified into normal other (To Do) section
    sections = splitReadyIssues(
      useBoardStore.getState().issues,
      new Date('2026-10-07'),
      testColumns
    );
    expect(sections.other.length).toBe(1);
    expect(sections.other[0].key).toBe('PROJ-302');
  });

  it('reassigning an issue on People view while offline applies optimistically in <50ms and queues in outbox', async () => {
    const task: JiraIssue = {
      id: '401',
      key: 'PROJ-401',
      summary: 'Task to reassign to teammate',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: null, // initially unassigned
      priority: 'high',
      issue_type: 'task',
      updated_at: '2026-10-07T12:00:00Z',
    };

    useBoardStore.setState({
      issues: [task],
      columns: testColumns,
      currentView: 'people',
      offlineOutbox: [],
      syncStatus: 'synced',
    });

    // Simulate network drop
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const start = performance.now();
    await useBoardStore.getState().updateIssueOptimistic('PROJ-401', {
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
    });
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(50);

    const updatedIssue = useBoardStore.getState().issues.find((i) => i.key === 'PROJ-401');
    expect(updatedIssue?.assignee?.displayName).toBe('Alex Lead');
    expect(updatedIssue?.assignee?.accountId).toBe('usr-alex');
    expect(updatedIssue?._optimisticState).toBe('pending');

    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('update_issue');
    expect(outbox[0].payload).toEqual({
      assignee_name: 'Alex Lead',
      assignee_account_id: 'usr-alex',
    });
  });

  it('marking an issue as Done on People view while offline remains visible crossed out within 24h', async () => {
    const task: JiraIssue = {
      id: '402',
      key: 'PROJ-402',
      summary: 'Task completed by Alex on People board',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: { displayName: 'Alex Lead', accountId: 'usr-alex' },
      priority: 'medium',
      issue_type: 'task',
      updated_at: '2026-10-07T10:00:00Z',
    };

    useBoardStore.setState({
      issues: [task],
      columns: testColumns,
      currentView: 'people',
      offlineOutbox: [],
      syncStatus: 'synced',
    });

    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const start = performance.now();
    await useBoardStore.getState().transitionIssueOptimistic('PROJ-402', 'done', 'Done');
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(50);

    const updatedIssue = useBoardStore.getState().issues.find((i) => i.key === 'PROJ-402');
    expect(updatedIssue?.status.category).toBe('done');
    expect(updatedIssue?.status.name).toBe('Done');
    expect(updatedIssue?._optimisticState).toBe('pending');

    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox.length).toBe(1);
    expect(outbox[0].action).toBe('transition_issue');
    expect(outbox[0].payload).toEqual({
      target_category: 'done',
      target_status: 'Done',
    });
  });

  it('persists selected "Who is Me" user and selected view in localStorage even while offline', async () => {
    // 1. Simulate offline environment
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // 2. Select different user while offline
    useBoardStore.getState().setCurrentUser('Sarah Connor');
    expect(useBoardStore.getState().currentUser).toBe('Sarah Connor');
    expect(window.localStorage.getItem('ha_jira_current_user')).toBe('Sarah Connor');

    // 3. Switch dashboard views while offline
    useBoardStore.getState().setCurrentView('people');
    expect(useBoardStore.getState().currentView).toBe('people');
    expect(window.localStorage.getItem('ha_jira_current_view')).toBe('people');

    useBoardStore.getState().setCurrentView('backlog');
    expect(useBoardStore.getState().currentView).toBe('backlog');
    expect(window.localStorage.getItem('ha_jira_current_view')).toBe('backlog');
  });

  it('preserves issue_links during offline optimistic mutations and enqueues payload safely', async () => {
    const issueWithLinks: JiraIssue = {
      id: '501',
      key: 'PROJ-501',
      summary: 'Task with links to preserve',
      status: { id: '11', name: 'To Do', category: 'todo' },
      priority: 'medium',
      issue_type: 'task',
      updated_at: '2026-10-07T12:00:00Z',
      issue_links: [
        {
          id: 'link-501',
          relationship: 'clones',
          direction: 'outward',
          issue: {
            id: '502',
            key: 'PROJ-502',
            summary: 'Cloned task',
            status: { id: '13', name: 'Done', category: 'done' },
          },
        },
      ],
    };

    useBoardStore.setState({
      issues: [issueWithLinks],
      columns: testColumns,
      offlineOutbox: [],
    });

    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const start = performance.now();
    await useBoardStore.getState().updateIssueOptimistic('PROJ-501', {
      summary: 'Updated Task Title Offline',
    });
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(50);

    const updated = useBoardStore.getState().issues.find((i) => i.key === 'PROJ-501');
    expect(updated?.summary).toBe('Updated Task Title Offline');
    expect(updated?.issue_links?.length).toBe(1);
    expect(updated?.issue_links?.[0].relationship).toBe('clones');
    expect(updated?.issue_links?.[0].issue.key).toBe('PROJ-502');
  });

  it('automatically flushes offline queue and transitions syncStatus to synced when websocket reconnects', async () => {
    const issue: JiraIssue = {
      id: '601',
      key: 'PROJ-601',
      summary: 'Disconnect test task',
      status: { id: '11', name: 'To Do', category: 'todo' },
      priority: 'medium',
      issue_type: 'task',
      updated_at: '2026-10-07T12:00:00Z',
    };

    useBoardStore.setState({
      issues: [issue],
      columns: testColumns,
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
      wsConnected: true,
    });

    // 1. Web interface disconnects from network
    useBoardStore.getState().setWsConnected(false);
    expect(useBoardStore.getState().wsConnected).toBe(false);

    // 2. User makes a change while offline
    global.fetch = vi.fn().mockRejectedValue(new Error('Failed to fetch'));

    await useBoardStore.getState().updateIssueOptimistic('PROJ-601', {
      summary: 'Task updated while disconnected',
    });

    // Marked as offline with 1 pending
    expect(useBoardStore.getState().syncStatus).toBe('offline');
    expect(useBoardStore.getState().pendingSyncCount).toBe(1);
    expect(useBoardStore.getState().offlineOutbox.length).toBe(1);

    // 3. Network connection is restored: backend responds to fetch
    const syncedIssue: JiraIssue = {
      ...issue,
      summary: 'Task updated while disconnected',
      updated_at: '2026-10-07T12:05:00Z',
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => syncedIssue,
    } as Response);

    // 4. WebSocket connection is restored
    useBoardStore.getState().setWsConnected(true);

    // Wait for the async flush triggered by setWsConnected to complete
    await vi.waitFor(() => {
      expect(useBoardStore.getState().syncStatus).toBe('synced');
    });

    expect(useBoardStore.getState().wsConnected).toBe(true);
    expect(useBoardStore.getState().pendingSyncCount).toBe(0);
    expect(useBoardStore.getState().offlineOutbox.length).toBe(0);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/issues/PROJ-601'),
      expect.objectContaining({ method: 'PATCH' })
    );
  });

  it('scheduling a task to tomorrow while offline updates optimistically, enqueues to outbox, and flushes cleanly on reconnect', async () => {
    const fixedNow = new Date(2026, 9, 5, 10, 0, 0); // 2026-10-05 local
    const tomorrowStr = getTomorrowIsoDate(fixedNow);
    expect(tomorrowStr).toBe('2026-10-06');

    const activeTask: JiraIssue = {
      id: '701',
      key: 'PROJ-701',
      summary: 'Task to postpone until tomorrow',
      status: { id: '11', name: 'To Do', category: 'todo' },
      assignee: { accountId: 'usr-jacek', displayName: 'Jacek Marchwicki' },
      priority: 'medium',
      issue_type: 'task',
      start_date: '2026-10-05',
      due_date: '2026-10-05',
    };

    useBoardStore.setState({
      issues: [activeTask],
      columns: testColumns,
      currentUser: 'Jacek Marchwicki',
      activeFilters: ['my', 'active', 'hide_epics'],
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
    });

    // 1. Offline network failure
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    // 2. Schedule task to tomorrow optimistically
    await useBoardStore.getState().updateIssueOptimistic('PROJ-701', {
      start_date: tomorrowStr,
      due_date: tomorrowStr,
    });

    // 3. Verify immediate optimistic state update
    const updatedIssue = useBoardStore.getState().issues.find((i) => i.key === 'PROJ-701');
    expect(updatedIssue).toBeDefined();
    expect(updatedIssue?.start_date).toBe('2026-10-06');
    expect(updatedIssue?.due_date).toBe('2026-10-06');
    expect(updatedIssue?._optimisticState).toBe('pending');
    expect(isIssueActive(updatedIssue!, fixedNow)).toBe(false);
    expect(isIssueOverdue(updatedIssue!, fixedNow)).toBe(false);
    expect(isIssueExpedited(updatedIssue!, fixedNow)).toBe(false);

    // Filtered out of active-today view, still visible when active filter is off
    const activeFiltered = filterIssues(useBoardStore.getState().issues, {
      activeFilters: ['my', 'active', 'hide_epics'],
      currentUser: 'Jacek Marchwicki',
      now: fixedNow,
    });
    expect(activeFiltered).toHaveLength(0);

    // 4. Verify offline outbox persisted in store and localStorage
    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox).toHaveLength(1);
    expect(outbox[0].action).toBe('update_issue');
    expect(outbox[0].issueKey).toBe('PROJ-701');
    expect(outbox[0].payload).toEqual({
      start_date: '2026-10-06',
      due_date: '2026-10-06',
    });
    expect(useBoardStore.getState().syncStatus).toBe('offline');
    expect(useBoardStore.getState().pendingSyncCount).toBe(1);

    const persistedOutboxRaw = localStorage.getItem(LOCAL_STORAGE_OUTBOX_KEY);
    expect(persistedOutboxRaw).toContain('2026-10-06');

    // 5. Reconnect and flush offline outbox
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ...activeTask,
        start_date: tomorrowStr,
        due_date: tomorrowStr,
      }),
    } as Response);

    await useBoardStore.getState().flushOfflineQueue();

    expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
    expect(useBoardStore.getState().syncStatus).toBe('synced');
    expect(useBoardStore.getState().pendingSyncCount).toBe(0);
    const flushedIssue = useBoardStore.getState().issues.find((i) => i.key === 'PROJ-701');
    expect(flushedIssue?.start_date).toBe('2026-10-06');
    expect(flushedIssue?.due_date).toBe('2026-10-06');
    expect(flushedIssue?._optimisticState).toBe('synced');
  });

  it('completing a child last task while offline updates optimistically, enqueues outbox, triggers all-done celebration, and flushes on reconnect', async () => {
    vi.useFakeTimers();
    try {
      const childTask: JiraIssue = {
        id: '901',
        key: 'HOME-901',
        summary: 'Put away toys',
        status: { id: '11', name: 'To Do', category: 'todo' },
        assignee: { accountId: 'usr-tommy', displayName: 'Tommy' },
        priority: 'medium',
        issue_type: 'task',
      };

      useBoardStore.setState({
        issues: [childTask],
        columns: testColumns,
        accountTypes: { tommy: 'child' },
        celebrationMascot: 'random',
        currentDateKey: '2026-12-06',
        activeAllDoneCelebration: null,
        pendingQuickDone: null,
        offlineOutbox: [],
        syncStatus: 'synced',
        pendingSyncCount: 0,
      });

      // Complete offline failure
      global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

      useBoardStore.getState().markIssueDoneWithUndo('HOME-901', 'done', 'Done', 5000);
      useBoardStore.getState().scheduleAllDoneCelebration({
        personName: 'Tommy',
        issueKey: 'HOME-901',
        delayMs: 450,
      });

      // Immediate optimistic update (<50ms)
      expect(useBoardStore.getState().issues[0].status.category).toBe('done');

      // After settle delay -> celebration triggers offline
      vi.advanceTimersByTime(450);
      expect(useBoardStore.getState().activeAllDoneCelebration).not.toBeNull();
      expect(useBoardStore.getState().activeAllDoneCelebration?.personName).toBe('Tommy');

      // After 5s undo window expires -> offline transition enqueued to localStorage outbox
      await vi.advanceTimersByTimeAsync(5000);
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(1);
      expect(useBoardStore.getState().offlineOutbox[0].action).toBe('transition_issue');
      expect(useBoardStore.getState().offlineOutbox[0].issueKey).toBe('HOME-901');
      expect(localStorage.getItem(LOCAL_STORAGE_OUTBOX_KEY)).toContain('HOME-901');

      // Reconnect & flush
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ...childTask,
          status: { id: '13', name: 'Done', category: 'done' },
          updated_at: new Date().toISOString(),
        }),
      } as Response);

      // Optimistic completion timestamp is recorded immediately for the 2-minute animation window
      const optimisticUpdatedAt = useBoardStore.getState().issues[0].updated_at;
      expect(optimisticUpdatedAt).toBeDefined();

      await useBoardStore.getState().flushOfflineQueue();
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
      expect(useBoardStore.getState().syncStatus).toBe('synced');
    } finally {
      vi.useRealTimers();
    }
  });

  it('switching theme and dark variant while offline applies immediately, persists to localStorage, and does not enqueue outbox mutations', () => {
    document.documentElement.removeAttribute('data-theme');
    const originalMatchMedia = window.matchMedia;
    let systemScheme: 'dark' | 'light' = 'dark';
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches:
        query === '(prefers-color-scheme: dark)'
          ? systemScheme === 'dark'
          : query === '(prefers-color-scheme: light)'
            ? systemScheme === 'light'
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    try {
      useBoardStore.setState({
        theme: 'auto',
        darkVariant: 'standard',
        resolvedTheme: 'dark',
        offlineOutbox: [],
        syncStatus: 'offline',
        pendingSyncCount: 0,
      });

      global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

      const start = performance.now();
      useBoardStore.getState().setTheme('light');
      const elapsed = performance.now() - start;

      expect(elapsed).toBeLessThan(50);
      expect(useBoardStore.getState().theme).toBe('light');
      expect(useBoardStore.getState().resolvedTheme).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(localStorage.getItem('ha_jira_theme_mode')).toBe('light');
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
      expect(global.fetch).not.toHaveBeenCalled();

      // Switching dark variant while offline updates localStorage and applies when dark mode is active
      useBoardStore.getState().setTheme('dark');
      useBoardStore.getState().setDarkVariant('kiosk');
      expect(useBoardStore.getState().theme).toBe('dark');
      expect(useBoardStore.getState().darkVariant).toBe('kiosk');
      expect(useBoardStore.getState().resolvedTheme).toBe('kiosk');
      expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
      expect(localStorage.getItem('ha_jira_theme_mode')).toBe('dark');
      expect(localStorage.getItem('ha_jira_dark_variant')).toBe('kiosk');

      // Reset back to auto + standard dark, then verify system theme sync while offline
      useBoardStore.getState().setDarkVariant('standard');
      useBoardStore.getState().setTheme('auto');
      expect(useBoardStore.getState().resolvedTheme).toBe('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBeNull();

      systemScheme = 'light';
      useBoardStore.getState().syncSystemTheme();
      expect(useBoardStore.getState().resolvedTheme).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('sends stable client_mutation_id and Idempotency-Key header on createIssueOptimistic and preserves it across offline replay', async () => {
    useBoardStore.setState({
      issues: [],
      columns: testColumns,
      boardId: 'HOME',
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
    });

    const initialFetch = vi.fn().mockRejectedValue(new Error('Network timeout after server received POST'));
    global.fetch = initialFetch;

    await useBoardStore.getState().createIssueOptimistic({
      summary: 'Idempotent Offline Task',
      priority: 'high',
      issue_type: 'task',
      status_category: 'todo',
    });

    expect(initialFetch).toHaveBeenCalledTimes(1);
    const [, firstInit] = initialFetch.mock.calls[0];
    const firstBody = JSON.parse(firstInit.body as string);
    const firstHeaders = firstInit.headers as Record<string, string>;

    expect(typeof firstBody.client_mutation_id).toBe('string');
    expect(firstBody.client_mutation_id.length).toBeGreaterThan(0);
    expect(firstHeaders['Idempotency-Key']).toBe(firstBody.client_mutation_id);

    // Queued offline outbox item must preserve the EXACT same client_mutation_id
    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox).toHaveLength(1);
    expect(outbox[0].action).toBe('create_issue');
    expect(outbox[0].payload.client_mutation_id).toBe(firstBody.client_mutation_id);

    // Reconnect and flush offline queue -> replays exact same client_mutation_id + Idempotency-Key
    const replayFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: '501',
        key: 'HOME-501',
        summary: 'Idempotent Offline Task',
        priority: 'high',
        issue_type: 'task',
        status: { id: '1', name: 'To Do', category: 'todo' },
      }),
    } as Response);
    global.fetch = replayFetch;

    await useBoardStore.getState().flushOfflineQueue();

    expect(replayFetch).toHaveBeenCalledTimes(1);
    const [, replayInit] = replayFetch.mock.calls[0];
    const replayBody = JSON.parse(replayInit.body as string);
    const replayHeaders = replayInit.headers as Record<string, string>;

    expect(replayBody.client_mutation_id).toBe(firstBody.client_mutation_id);
    expect(replayHeaders['Idempotency-Key']).toBe(firstBody.client_mutation_id);
    expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
  });

  it('offline create (TMP-...) followed by offline edit remaps PATCH key in flushOfflineQueue so edit is not lost', async () => {
    useBoardStore.setState({
      issues: [],
      columns: testColumns,
      boardId: 'HOME',
      offlineOutbox: [],
      syncStatus: 'synced',
      pendingSyncCount: 0,
    });

    // 1. Offline: create issue + edit description on the temp key
    global.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const created = await useBoardStore.getState().createIssueOptimistic({
      summary: 'Offline Create Then Edit',
      priority: 'high',
      issue_type: 'task',
      status_category: 'todo',
    });

    expect(created).not.toBeNull();
    const tempKey = created!.key;
    expect(tempKey).toMatch(/^TMP-[a-z0-9]{12,}$/i);

    await useBoardStore.getState().updateIssueOptimistic(tempKey, {
      description: 'Description added offline',
    });

    const outboxBefore = useBoardStore.getState().offlineOutbox;
    expect(outboxBefore).toHaveLength(2);
    expect(outboxBefore[0].action).toBe('create_issue');
    expect(outboxBefore[0].issueKey).toBe(tempKey);
    expect(outboxBefore[0].payload.temp_key).toBe(tempKey);
    expect(outboxBefore[1].action).toBe('update_issue');
    expect(outboxBefore[1].issueKey).toBe(tempKey);

    // 2. Reconnect: backend returns HOME-1234 for POST /api/issues, then expects PATCH /api/issues/HOME-1234
    const flushFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/api/issues')) {
        return {
          ok: true,
          json: async () => ({
            id: '1234',
            key: 'HOME-1234',
            summary: 'Offline Create Then Edit',
            description: null,
            priority: 'high',
            issue_type: 'task',
            status: { id: '11', name: 'To Do', category: 'todo' },
          }),
        } as Response;
      }
      if (init?.method === 'PATCH' && url.includes('/api/issues/HOME-1234')) {
        const body = JSON.parse(init.body as string);
        return {
          ok: true,
          json: async () => ({
            id: '1234',
            key: 'HOME-1234',
            summary: 'Offline Create Then Edit',
            description: body.description,
            priority: 'high',
            issue_type: 'task',
            status: { id: '11', name: 'To Do', category: 'todo' },
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ detail: 'Not Found' }) } as Response;
    });
    global.fetch = flushFetch;

    await useBoardStore.getState().flushOfflineQueue();

    expect(flushFetch).toHaveBeenCalledTimes(2);
    expect(flushFetch.mock.calls[1][0]).toContain('/api/issues/HOME-1234');
    expect(flushFetch.mock.calls[1][1].method).toBe('PATCH');
    expect(JSON.parse(flushFetch.mock.calls[1][1].body)).toEqual({
      description: 'Description added offline',
    });

    const finalState = useBoardStore.getState();
    expect(finalState.offlineOutbox).toHaveLength(0);
    expect(finalState.issues.some((i) => i.key === tempKey)).toBe(false);
    const synced = finalState.issues.find((i) => i.key === 'HOME-1234');
    expect(synced).toBeDefined();
    expect(synced?.description).toBe('Description added offline');
  });

  it('queues transition_issue with target_status_id, transition_id, and allow_category_fallback offline and replays on reconnect', async () => {
    useBoardStore.setState({
      issues: [
        {
          id: '501',
          key: 'HOME-501',
          summary: 'Offline Polish transition task',
          priority: 'medium',
          issue_type: 'task',
          status: { id: '11', name: 'Do zrobienia', category: 'todo' },
        },
      ],
      columns: [
        { id: 'col-11', name: 'Do zrobienia', category: 'todo', status_ids: ['11'] },
        { id: 'col-50', name: 'Gotowe', category: 'done', status_ids: ['10050'] },
      ],
    });

    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await useBoardStore.getState().transitionIssueOptimistic('HOME-501', 'done', 'Gotowe', {
      targetStatusId: '10050',
      transitionId: '31',
      allowCategoryFallback: true,
    });

    const outbox = useBoardStore.getState().offlineOutbox;
    expect(outbox).toHaveLength(1);
    expect(outbox[0].action).toBe('transition_issue');
    expect(outbox[0].payload).toEqual({
      target_category: 'done',
      target_status: 'Gotowe',
      target_status_id: '10050',
      transition_id: '31',
      allow_category_fallback: true,
    });

    const flushFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: '501',
        key: 'HOME-501',
        summary: 'Offline Polish transition task',
        priority: 'medium',
        issue_type: 'task',
        status: { id: '10050', name: 'Gotowe', category: 'done' },
      }),
    } as Response);
    global.fetch = flushFetch;

    await useBoardStore.getState().flushOfflineQueue();

    expect(flushFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/issues/HOME-501/transition'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          target_category: 'done',
          target_status: 'Gotowe',
          target_status_id: '10050',
          transition_id: '31',
          allow_category_fallback: true,
        }),
      })
    );
    expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
    expect(useBoardStore.getState().issues[0].status.id).toBe('10050');
  });

  it('preserves offline outbox and skips PWA update while offline, then checks for PWA update and flushes outbox on reconnect', async () => {
    const originalNavigator = window.navigator;
    resetPwaStateForTests();
    window.sessionStorage.clear();

    const mockUpdate = vi.fn().mockResolvedValue(undefined);
    const mockReload = vi.fn();
    const swListeners: Record<string, Array<() => void>> = {};

    Object.defineProperty(window, 'navigator', {
      value: {
        ...originalNavigator,
        onLine: false,
        serviceWorker: {
          controller: {} as ServiceWorker,
          register: vi.fn().mockResolvedValue({
            scope: './',
            update: mockUpdate,
          }),
          addEventListener: vi.fn((type: string, cb: () => void) => {
            swListeners[type] = swListeners[type] || [];
            swListeners[type].push(cb);
          }),
          removeEventListener: vi.fn(),
        },
      },
      writable: true,
      configurable: true,
    });

    try {
      await registerServiceWorker({ reload: mockReload });

      // Offline mutation is applied optimistically and persisted in localStorage outbox
      global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
      await useBoardStore.getState().transitionIssueOptimistic('PROJ-201', 'done', 'Done');
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(1);
      expect(localStorage.getItem(LOCAL_STORAGE_OUTBOX_KEY)).toContain('PROJ-201');

      // While offline, PWA update check is skipped and offline version stays active
      await checkForPwaUpdate();
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(mockReload).not.toHaveBeenCalled();

      // Network becomes available -> mock online fetch before firing browser 'online' event
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ...backlogIssue,
          status: { id: '13', name: 'Done', category: 'done' },
        }),
      } as Response);
      Object.defineProperty(window.navigator, 'onLine', {
        value: true,
        configurable: true,
      });
      window.dispatchEvent(new Event('online'));
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      // Replaying offline outbox automatically drains persisted mutations on reconnect
      await vi.waitFor(() => {
        expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);
      });

      // Once new SW activates, PWA auto-reloads cleanly into the updated version
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).toHaveBeenCalledTimes(1);
    } finally {
      resetPwaStateForTests();
      Object.defineProperty(window, 'navigator', {
        value: originalNavigator,
        writable: true,
        configurable: true,
      });
    }
  });
});
