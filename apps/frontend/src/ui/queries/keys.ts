import type { SearchScope, Shelf } from '@/application/boards'

export type AgendaView = 'today' | 'upcoming' | 'mine' | { filterId: string }

// Invalidating a key also invalidates every key it is a prefix of, so a board
// and everything under it starts with `boards()`.
const boards = () => ['boards'] as const
const board = (boardId: string) => [...boards(), boardId] as const
const task = (boardId: string, taskId: string) =>
  [...board(boardId), 'tasks', taskId] as const
const sharing = (boardId: string) => [...board(boardId), 'sharing'] as const
const agendas = () => ['agenda'] as const
const searches = () => ['search'] as const
const keyPrefixes = () => ['keyPrefixes'] as const

export const keys = {
  boards,
  board,
  sharing,
  peopleSuggestions: (boardId: string, term: string) =>
    [...sharing(boardId), 'people', term] as const,
  shelf: (boardId: string, shelf: Shelf) => [...board(boardId), shelf] as const,
  fieldUsage: (boardId: string, fieldId: string) =>
    [...board(boardId), 'fields', fieldId, 'usage'] as const,
  // Outside `boards()`: a change of the board must not search again while
  // the picker is open.
  fieldPeople: (boardId: string, fieldId: string, text: string) =>
    ['fieldPeople', boardId, fieldId, text] as const,
  completions: (boardId: string, zone: string) =>
    [...board(boardId), 'completions', zone] as const,
  // Outside `boards()`: a picture never changes under its id, so a change of
  // the board must not fetch it again.
  backgroundImage: (boardId: string, imageId: string | null) =>
    ['backgroundImage', boardId, imageId] as const,
  // Outside `boards()`: after a change each part of the task reads again on
  // its own route.
  taskDetails: (boardId: string, taskId: string) =>
    ['taskDetails', boardId, taskId] as const,
  description: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'description'] as const,
  history: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'history'] as const,
  comments: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'comments'] as const,
  commentEdits: (boardId: string, taskId: string, commentId: string) =>
    [...task(boardId, taskId), 'comments', commentId, 'edits'] as const,
  reminders: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'reminders'] as const,
  links: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'links'] as const,
  references: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'references'] as const,
  following: (boardId: string, taskId: string) =>
    [...task(boardId, taskId), 'following'] as const,
  agendas,
  agenda: (view: AgendaView) => [...agendas(), view] as const,
  searches,
  search: (text: string, scope: SearchScope) =>
    [...searches(), text, scope] as const,
  keyPrefixes,
  keyPrefix: (keyPrefix: string) => [...keyPrefixes(), keyPrefix] as const,
  binnedBoards: () => ['binnedBoards'] as const,
  filters: () => ['filters'] as const,
  templates: () => ['templates'] as const,
  labels: () => ['labels'] as const,
  sectionNames: () => ['sectionNames'] as const,
  people: () => ['people'] as const,
  projects: () => ['projects'] as const,
  intent: (intentId: string) => ['intent', intentId] as const,
  notifications: () => ['notifications'] as const,
  unreadNotifications: () => ['unreadNotifications'] as const,
  unreadByProject: () => ['unreadByProject'] as const,
  settings: () => ['settings'] as const,
  notificationPreferences: () => ['notificationPreferences'] as const,
  emojis: (lang: string) => ['emojis', lang] as const
}
