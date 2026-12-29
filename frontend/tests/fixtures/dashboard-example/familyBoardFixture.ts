import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FAMILY_DASHBOARD_FIXED_TIME = new Date('2026-10-15T18:30:00Z');

export const FAMILY_AVATAR_FILES: Record<string, string> = {
  'avatar_jack.jpg': path.join(__dirname, 'avatar_jack.jpg'),
  'avatar_anna.jpg': path.join(__dirname, 'avatar_anna.jpg'),
  'avatar_luna.jpg': path.join(__dirname, 'avatar_luna.jpg'),
  'avatar_zoe.jpg': path.join(__dirname, 'avatar_zoe.jpg'),
};

export const FAMILY_ISSUE_BACKGROUNDS: Record<string, string> = {
  'HOME-412': path.join(__dirname, 'task_allowance.jpg'),
  'HOME-415': path.join(__dirname, 'task_water.jpg'),
  'HOME-418': path.join(__dirname, 'task_sleep.jpg'),
  'HOME-398': path.join(__dirname, 'task_wall_patch.jpg'),
  'HOME-374': path.join(__dirname, 'task_health_book.jpg'),
  'HOME-389': path.join(__dirname, 'task_bedsheets.jpg'),
  'HOME-352': path.join(__dirname, 'task_passwords.jpg'),
  'HOME-405': path.join(__dirname, 'task_teeth.jpg'),
  'HOME-409': path.join(__dirname, 'task_vitamins.jpg'),
  'HOME-402': path.join(__dirname, 'task_reading.jpg'),
  'HOME-410': path.join(__dirname, 'task_braces.jpg'),
  'HOME-411': path.join(__dirname, 'task_homework.jpg'),
  'HOME-413': path.join(__dirname, 'task_backpack.jpg'),
  'HOME-420': path.join(__dirname, 'task_bicycles.jpg'),
  'HOME-421': path.join(__dirname, 'task_jackets.jpg'),
};

export const FAMILY_USERS = [
  {
    account_id: 'fam-jack',
    display_name: 'Jack',
    avatar_url: '/api/test/family-avatars/avatar_jack.jpg',
  },
  {
    account_id: 'fam-anna',
    display_name: 'Anna',
    avatar_url: '/api/test/family-avatars/avatar_anna.jpg',
  },
  {
    account_id: 'fam-luna',
    display_name: 'Luna',
    avatar_url: '/api/test/family-avatars/avatar_luna.jpg',
  },
  {
    account_id: 'fam-zoe',
    display_name: 'Zoe',
    avatar_url: '/api/test/family-avatars/avatar_zoe.jpg',
  },
];

export const FAMILY_ACCOUNT_TYPES = {
  account_types: {
    luna: 'child',
    zoe: 'child',
  },
};

export const FAMILY_GEMINI_STATS = {
  enabled: true,
  daily_count: 2,
  daily_limit: 100,
  model: 'gemini-2.5-flash-image',
};

const [jack, anna, luna, zoe] = FAMILY_USERS;

export const FAMILY_BOARD_RESPONSE = {
  board_id: 'HOME',
  board_name: 'HOME Board',
  sprint_name: 'Active Issues',
  jira_url: 'https://family.atlassian.net',
  gemini_configured: true,
  gemini_stats: FAMILY_GEMINI_STATS,
  columns: [
    { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['10003'] },
    { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
    { id: 'col-done', name: 'Done', category: 'done', status_ids: ['4'] },
    { id: 'col-backlog', name: 'Backlog', category: 'todo', status_ids: ['10001'] },
  ],
  issues: [
    // Jack (Parent)
    {
      id: '15917',
      key: 'HOME-412',
      summary: "Review kids' allowance & savings",
      issue_type: 'task',
      priority: 'medium',
      status: { id: '2', name: 'In Progress', category: 'inprogress' },
      assignee: jack,
      rank: '0|hzzzz0:',
      updated_at: '2026-10-15T12:00:00Z',
    },
    {
      id: '15920',
      key: 'HOME-415',
      summary: 'Buy bottled water for school',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: jack,
      rank: '0|hzzzz2:',
      updated_at: '2026-10-15T11:30:00Z',
    },
    {
      id: '15928',
      key: 'HOME-418',
      summary: 'Home Tasks Manager - sleep time',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: jack,
      rank: '0|hzzzz4:',
      updated_at: '2026-10-15T10:15:00Z',
    },
    {
      id: '15862',
      key: 'HOME-398',
      summary: 'Patch 10mm drill hole in concrete wall',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: jack,
      rank: '0|hzzzz6:',
      updated_at: '2026-10-14T19:00:00Z',
    },

    // Anna (Parent)
    {
      id: '14782',
      key: 'HOME-374',
      summary: "Update Luna's health record book",
      issue_type: 'task',
      priority: 'medium',
      status: { id: '2', name: 'In Progress', category: 'inprogress' },
      assignee: anna,
      recreate_after: '2m',
      rank: '0|hzzzz1:',
      updated_at: '2026-10-15T13:10:00Z',
    },
    {
      id: '15094',
      key: 'HOME-389',
      summary: "Wash kids' bedsheets",
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: anna,
      recreate_after: '2m',
      rank: '0|hzzzz3:',
      updated_at: '2026-10-15T09:20:00Z',
    },
    {
      id: '11635',
      key: 'HOME-352',
      summary: 'Check emails in password manager',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: anna,
      rank: '0|hzzzz5:',
      updated_at: '2026-10-14T16:40:00Z',
    },

    // Luna (Child)
    {
      id: '15908',
      key: 'HOME-405',
      summary: 'Brush teeth & wash up',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: luna,
      recreate_after: '1d',
      rank: '0|hzzzz7:',
      updated_at: '2026-10-15T07:30:00Z',
    },
    {
      id: '15922',
      key: 'HOME-409',
      summary: 'Give daily vitamin syrup',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '4', name: 'Done', category: 'done' },
      assignee: luna,
      recreate_after: '1d',
      rank: '0|hzzzz8:',
      updated_at: '2026-10-15T16:24:00Z',
    },
    {
      id: '15918',
      key: 'HOME-402',
      summary: 'Evening reading practice',
      issue_type: 'story',
      priority: 'medium',
      status: { id: '4', name: 'Done', category: 'done' },
      assignee: luna,
      rank: '0|hzzzz9:',
      updated_at: '2026-10-15T10:37:00Z',
    },

    // Zoe (Child)
    {
      id: '15915',
      key: 'HOME-410',
      summary: 'Orthodontic braces adjustment',
      issue_type: 'task',
      priority: 'highest',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: zoe,
      due_date: '2026-10-12',
      recreate_after: '2d',
      rank: '0|hzzzza:',
      updated_at: '2026-10-12T08:00:00Z',
    },
    {
      id: '15914',
      key: 'HOME-411',
      summary: 'Check if there is homework',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '10003', name: 'To Do', category: 'todo' },
      assignee: zoe,
      recreate_after: '1d',
      rank: '0|hzzzzb:',
      updated_at: '2026-10-15T14:00:00Z',
    },
    {
      id: '15924',
      key: 'HOME-413',
      summary: 'Pack backpack for tomorrow',
      issue_type: 'task',
      priority: 'medium',
      status: { id: '4', name: 'Done', category: 'done' },
      assignee: zoe,
      rank: '0|hzzzzc:',
      updated_at: '2026-10-15T17:45:00Z',
    },

    // Backlog
    {
      id: '15930',
      key: 'HOME-420',
      summary: 'Service family bicycles for weekend ride',
      issue_type: 'task',
      priority: 'low',
      status: { id: '10001', name: 'Backlog', category: 'todo' },
      assignee: jack,
      rank: '0|hzzzzd:',
      updated_at: '2026-10-10T10:00:00Z',
    },
    {
      id: '15931',
      key: 'HOME-421',
      summary: 'Sort outgrown winter jackets for donation',
      issue_type: 'task',
      priority: 'low',
      status: { id: '10001', name: 'Backlog', category: 'todo' },
      assignee: anna,
      rank: '0|hzzzze:',
      updated_at: '2026-10-09T10:00:00Z',
    },
  ],
};

export function readFixtureImage(filePath: string): Buffer {
  return fs.readFileSync(filePath);
}
