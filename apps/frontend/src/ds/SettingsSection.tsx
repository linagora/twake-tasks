import { CircleFilled } from '@linagora/twake-icons'
import {
  Box,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
  type Theme
} from '@linagora/twake-mui'
import { useId, type ReactElement, type ReactNode } from 'react'

import { Icon, type IconProps } from '@/ds/Icon'

// primary.light is a pale blue in both schemes, too bright behind a dark page.
export const tonal = (theme: Theme) => ({
  bgcolor: theme.vars.palette.primary.light,
  ...theme.applyStyles('dark', {
    bgcolor: theme.alpha(theme.vars.palette.primary.main, 0.2)
  })
})

export function SettingsSection({
  title,
  hint,
  aside,
  children
}: {
  title: string
  hint: string
  /** At the right of the title: a status or the section's main action. */
  aside?: ReactNode
  children: ReactNode
}): ReactElement {
  const headingId = useId()
  return (
    <Box
      component="section"
      aria-labelledby={headingId}
      sx={{ maxWidth: 720, minWidth: 0 }}
    >
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 2,
          rowGap: 1,
          mb: 2
        }}
      >
        <Box sx={{ flex: '1 1 16rem', minWidth: 0 }}>
          <Typography
            id={headingId}
            variant="h6"
            component="h2"
            sx={{ fontSize: 16, fontWeight: 500 }}
          >
            {title}
          </Typography>
          <Typography variant="body1" color="textSecondary" component="p">
            {hint}
          </Typography>
        </Box>
        {aside}
      </Box>
      {children}
    </Box>
  )
}

/** The settings pages as a row of pills, one shown at a time. */
export function SettingsTabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
  idOf,
  panelId
}: {
  label: string
  value: T
  tabs: { id: T; icon: IconProps['icon']; label: string }[]
  onChange: (id: T) => void
  idOf: (id: T) => string
  panelId: string
}): ReactElement {
  return (
    <Tabs
      segmented
      value={value}
      variant="scrollable"
      scrollButtons={false}
      aria-label={label}
      onChange={(_event, next: T) => {
        onChange(next)
      }}
      sx={{
        display: 'inline-flex',
        maxWidth: '100%',
        mb: 3,
        '& .MuiTab-root': { minHeight: 40, px: 2 },
        '&& .MuiTab-root.Mui-selected': { color: 'primary.main' }
      }}
    >
      {tabs.map(tab => (
        <Tab
          key={tab.id}
          value={tab.id}
          icon={<Icon icon={tab.icon} size={18} />}
          iconPosition="start"
          label={tab.label}
          id={idOf(tab.id)}
          aria-controls={panelId}
        />
      ))}
    </Tabs>
  )
}

const SWITCH_CELL = { width: { xs: 64, sm: 140 }, px: 1 } as const

/** Events in rows, each with a switch per column. */
export function SwitchTable({
  columns,
  children
}: {
  /** The heading of the events, then one per column of switches. */
  columns: [string, ...string[]]
  children: ReactNode
}): ReactElement {
  const [first, ...rest] = columns
  return (
    <Table
      size="small"
      sx={{
        // twake-mui grids a table with grey cells and outlines.
        '& thead, & th, & td': { bgcolor: 'transparent', outline: 0 },
        // A long column name wraps rather than widen the table on a phone.
        '&& th': {
          borderBottom: 1,
          borderColor: 'divider',
          overflowWrap: 'anywhere'
        },
        '& td': { borderBottom: 0, py: 1.5 },
        '& th': { color: 'text.secondary', py: 1.5 }
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell>{first}</TableCell>
          {rest.map(column => (
            <TableCell key={column} sx={SWITCH_CELL}>
              {column}
            </TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  )
}

export function SwitchRow({
  icon,
  label,
  hint,
  switches
}: {
  icon: IconProps['icon']
  label: string
  hint: string
  switches: { key: string; control: ReactNode }[]
}): ReactElement {
  return (
    <TableRow>
      <TableCell>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: { xs: 1.5, sm: 3 }
          }}
        >
          <Box sx={{ display: 'flex', color: 'text.secondary', pt: 0.25 }}>
            <Icon icon={icon} size={20} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body1">{label}</Typography>
            <Typography variant="caption" color="textSecondary" component="p">
              {hint}
            </Typography>
          </Box>
        </Box>
      </TableCell>
      {switches.map(each => (
        <TableCell key={each.key} sx={SWITCH_CELL}>
          {each.control}
        </TableCell>
      ))}
    </TableRow>
  )
}

/** A titled setting under a section, its control at the right. */
export function SettingsLine({
  title,
  hint,
  control
}: {
  title: string
  hint: string
  /** The control, given the id of the title that names it. */
  control: (titleId: string) => ReactNode
}): ReactElement {
  const titleId = useId()
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 3,
        rowGap: 1.5,
        mt: 3,
        // A select keeps its width whichever choice it shows.
        '& .MuiInputBase-root': { minWidth: 230 }
      }}
    >
      <Box sx={{ flex: '1 1 16rem', minWidth: 0 }}>
        <Typography
          id={titleId}
          variant="h6"
          component="h3"
          sx={{ fontSize: 16, fontWeight: 500 }}
        >
          {title}
        </Typography>
        <Typography variant="caption" color="textSecondary" component="p">
          {hint}
        </Typography>
      </Box>
      {control(titleId)}
    </Box>
  )
}

/** A short word in green saying the setting is on, such as "Active". */
export function StatusChip({ label }: { label: string }): ReactElement {
  return (
    <Box
      component="span"
      sx={theme => ({
        ...theme.typography.caption,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1.25,
        py: 0.25,
        borderRadius: 100,
        whiteSpace: 'nowrap',
        color: theme.vars.palette.success.dark,
        bgcolor: theme.alpha(theme.vars.palette.success.main, 0.12),
        ...theme.applyStyles('dark', {
          color: theme.vars.palette.success.main
        })
      })}
    >
      <Icon icon={CircleFilled} size={8} />
      {label}
    </Box>
  )
}
