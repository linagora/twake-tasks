import type { RouteObject } from 'react-router'

import { AgendaScreen, FilterScreen } from '@/ui/agenda/AgendaScreen'
import { FiltersScreen } from '@/ui/agenda/FiltersScreen'
import { SearchScreen } from '@/ui/agenda/SearchScreen'
import { ShelfScreen } from '@/ui/boards/Archive'
import { BinScreen } from '@/ui/boards/Bin'
import { BoardScreen } from '@/ui/boards/BoardScreen'
import { BoardsScreen } from '@/ui/boards/BoardsScreen'
import { NotificationsScreen } from '@/ui/boards/Notifications'
import {
  EmbedBoardScreen,
  EmbedLayout,
  EmbedNewTask,
  EmbedProjectScreen
} from '@/ui/embed/Embed'
import { SettingsScreen } from '@/ui/settings/SettingsScreen'
import { AppShell } from '@/ui/shell/AppShell'
import { CrashScreen, NotFoundScreen } from '@/ui/shell/Problems'

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      {
        errorElement: <CrashScreen />,
        children: [
          { path: '/', element: <BoardsScreen /> },
          { path: '/archives', element: <BoardsScreen shelf="archived" /> },
          { path: '/bin', element: <BinScreen /> },
          { path: '/boards/:boardId', element: <BoardScreen /> },
          {
            path: '/boards/:boardId/archived',
            element: <ShelfScreen shelf="archived" />
          },
          {
            path: '/boards/:boardId/trash',
            element: <ShelfScreen shelf="trash" />
          },
          { path: '/today', element: <AgendaScreen view="today" /> },
          { path: '/upcoming', element: <AgendaScreen view="upcoming" /> },
          { path: '/mine', element: <AgendaScreen view="mine" /> },
          { path: '/filters', element: <FiltersScreen /> },
          { path: '/filters/:filterId', element: <FilterScreen /> },
          { path: '/search', element: <SearchScreen /> },
          { path: '/notifications', element: <NotificationsScreen /> },
          { path: '/settings', element: <SettingsScreen /> },
          { path: '*', element: <NotFoundScreen /> }
        ]
      }
    ]
  },
  {
    path: '/embed/projects/:projectId',
    element: <EmbedLayout />,
    children: [
      {
        errorElement: <CrashScreen />,
        children: [
          { index: true, element: <EmbedProjectScreen /> },
          { path: 'new', element: <EmbedNewTask /> },
          { path: 'boards/:boardId', element: <EmbedBoardScreen /> },
          {
            path: 'boards/:boardId/archived',
            element: <ShelfScreen shelf="archived" flush />
          },
          {
            path: 'boards/:boardId/trash',
            element: <ShelfScreen shelf="trash" flush />
          }
        ]
      }
    ]
  }
]
