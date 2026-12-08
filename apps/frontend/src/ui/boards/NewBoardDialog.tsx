import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  FormControlLabel,
  FormGroup,
  TextField,
  Typography
} from '@linagora/twake-mui'
import { useId, useState, type ReactElement } from 'react'

import {
  ApiError,
  BOARD_PRESETS,
  type BoardCopy,
  type BoardPreset,
  type Project
} from '@/application/boards'
import { DialogHeader } from '@/ds/DialogHeader'
import { BesideAvatar, FormRows, hintId, LabeledField } from '@/ds/LabeledField'
import { isAdmin, type Board, type BoardSummary } from '@/domain/board'
import { BoardIconButton } from '@/ui/boards/BoardIconButton'
import {
  useBoards,
  useCreateBoard,
  useKeyPrefixCheck,
  useProjects
} from '@/ui/queries/boards'
import { focusOnMount } from '@/ui/focusOnMount'
import { useI18n } from '@/ui/i18n/useI18n'

function suggestedPrefix(name: string): string {
  return name
    .normalize('NFD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 3)
}

const NEW_PROJECT = 'new'

const isPreset = (value: string): value is BoardPreset =>
  (BOARD_PRESETS as readonly string[]).includes(value)

function useBoardTemplates(): BoardSummary[] {
  return (useBoards().data ?? [])
    .filter(board => board.boardTemplate && !board.archived)
    .sort((a, b) => a.name.localeCompare(b.name))
}

// The projects a copy may go to, the board's own first. An embed shows one
// project, so the copy stays in it to open there.
function useCopyTargets(
  projectId: string | undefined,
  embedded: boolean
): Project[] | undefined {
  const projects = useProjects().data
  if (!projects) return undefined
  if (embedded) return projects.filter(({ id }) => id === projectId)
  return projects
    .filter(project => isAdmin(project.role) && !project.personal)
    .sort((a, b) => Number(b.id === projectId) - Number(a.id === projectId))
}

/** With `copying`, a copy of that board; else a new board, from a preset or a board template. */
export function NewBoardDialog({
  copying,
  embedded = false,
  onClose,
  onCreated
}: {
  copying?: Board | undefined
  embedded?: boolean
  onClose: () => void
  onCreated: (board: Board) => void
}): ReactElement {
  const { t, lang } = useI18n()
  const titleId = useId()
  const nameId = useId()
  const prefixId = useId()
  const startId = useId()
  const projectFieldId = useId()
  const [name, setName] = useState(
    copying ? t('copyBoard.defaultName', { name: copying.name }) : ''
  )
  const [icon, setIcon] = useState<string | null>(copying?.icon ?? null)
  const [typedPrefix, setTypedPrefix] = useState<string | null>(null)
  const wanted = typedPrefix ?? suggestedPrefix(name)
  const check = useKeyPrefixCheck(wanted)
  const taken = check?.available === false
  // A prefix made from the name gives way to a free one; a typed one is the
  // person's choice, which they swap themselves.
  const proposed = typedPrefix === null && taken ? check.suggestion : null
  const keyPrefix = proposed ?? wanted
  const create = useCreateBoard()

  const templates = useBoardTemplates()
  const [picked, setPicked] = useState<string>('kanban')
  const template = templates.find(({ id }) => id === picked)
  // A template unmarked meanwhile falls back to the default preset.
  const preset: BoardPreset | undefined = template
    ? undefined
    : isPreset(picked)
      ? picked
      : 'kanban'
  const start = template?.id ?? preset
  const targets = useCopyTargets(copying?.project.id, embedded)
  const [chosenProject, setChosenProject] = useState<string | null>(null)
  const projectId =
    chosenProject ??
    (embedded || targets?.some(({ id }) => id === copying?.project.id)
      ? (copying?.project.id ?? NEW_PROJECT)
      : NEW_PROJECT)
  const [withTasks, setWithTasks] = useState(true)
  const [assignees, setAssignees] = useState(true)
  const [dueDates, setDueDates] = useState(false)
  const copyOf: BoardCopy | undefined = copying
    ? {
        boardId: copying.id,
        tasks: withTasks,
        assignees: withTasks && assignees,
        dueDates: withTasks && dueDates
      }
    : template && {
        boardId: template.id,
        tasks: true,
        assignees: false,
        dueDates: false
      }

  const error = create.error
  const refused =
    error instanceof ApiError &&
    error.code === 'key_prefix_taken' &&
    create.variables?.keyPrefix === keyPrefix
  const prefixTaken = refused || (typedPrefix !== null && taken)
  const freePrefix =
    prefixTaken && taken && check.suggestion !== keyPrefix
      ? check.suggestion
      : null
  const option = (
    label: string,
    checked: boolean,
    set: (checked: boolean) => void,
    disabled = false
  ) => (
    <FormControlLabel
      label={label}
      disabled={disabled}
      control={
        <Checkbox
          checked={checked}
          onChange={event => {
            set(event.target.checked)
          }}
        />
      }
    />
  )

  return (
    <Dialog open onClose={onClose} aria-labelledby={titleId} size="small">
      <form
        onSubmit={event => {
          event.preventDefault()
          create.mutate(
            {
              name: name.trim(),
              keyPrefix,
              language: lang,
              ...(icon && { icon }),
              ...(!copyOf && preset && { preset }),
              ...(copying && projectId !== NEW_PROJECT && { projectId }),
              ...(copyOf && { copyOf })
            },
            { onSuccess: onCreated }
          )
        }}
      >
        <DialogHeader
          id={titleId}
          title={
            copying
              ? t('copyBoard.title', { name: copying.name })
              : t('newBoard.title')
          }
          close={{ label: t('newBoard.close'), onClick: onClose }}
        />
        <Divider />
        <DialogContent>
          <FormRows>
            {!copying && (
              <Typography variant="body1" color="textSecondary">
                {t('newBoard.intro')}
              </Typography>
            )}
            <BesideAvatar
              avatar={<BoardIconButton icon={icon} onPick={setIcon} />}
            >
              <LabeledField id={nameId} label={t('newBoard.name')}>
                <TextField
                  id={nameId}
                  value={name}
                  placeholder={t('newBoard.namePlaceholder')}
                  onChange={event => {
                    setName(event.target.value)
                  }}
                  required
                  fullWidth
                  inputRef={focusOnMount}
                  slotProps={{ htmlInput: { maxLength: 100 } }}
                />
              </LabeledField>
            </BesideAvatar>
            <LabeledField
              id={prefixId}
              label={t('newBoard.keyPrefix')}
              error={prefixTaken}
              hint={
                prefixTaken
                  ? t('newBoard.keyPrefixTaken', { prefix: keyPrefix })
                  : proposed
                    ? t('newBoard.keyPrefixProposed', {
                        prefix: wanted,
                        suggestion: proposed
                      })
                    : t('newBoard.keyPrefixHelp')
              }
              action={
                freePrefix && (
                  <Button
                    variant="text"
                    size="small"
                    onClick={() => {
                      setTypedPrefix(freePrefix)
                      create.reset()
                    }}
                  >
                    {t('newBoard.useKeyPrefix', { prefix: freePrefix })}
                  </Button>
                )
              }
            >
              <TextField
                id={prefixId}
                value={keyPrefix}
                placeholder={t('newBoard.keyPrefixPlaceholder')}
                onChange={event => {
                  setTypedPrefix(event.target.value.toUpperCase())
                  create.reset()
                }}
                required
                error={prefixTaken}
                slotProps={{
                  htmlInput: {
                    maxLength: 10,
                    size: 12,
                    pattern: '[A-Z][A-Z0-9]*',
                    'aria-describedby': hintId(prefixId)
                  }
                }}
              />
            </LabeledField>
            {copying ? (
              <div>
                <LabeledField
                  id={projectFieldId}
                  label={t('copyBoard.project')}
                  hint={t('copyBoard.projectHelp')}
                >
                  <TextField
                    id={projectFieldId}
                    select
                    fullWidth
                    value={projectId}
                    onChange={event => {
                      setChosenProject(event.target.value)
                    }}
                    slotProps={{
                      select: { native: true },
                      htmlInput: { 'aria-describedby': hintId(projectFieldId) }
                    }}
                  >
                    {targets?.map(project => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                    {!embedded && (
                      <option value={NEW_PROJECT}>
                        {t('copyBoard.newProject')}
                      </option>
                    )}
                  </TextField>
                </LabeledField>
                <FormGroup className="u-mt-1">
                  {option(t('copyBoard.tasks'), withTasks, setWithTasks)}
                  <FormGroup className="u-pl-2">
                    {option(
                      t('copyBoard.assignees'),
                      withTasks && assignees,
                      setAssignees,
                      !withTasks
                    )}
                    {option(
                      t('copyBoard.dueDates'),
                      withTasks && dueDates,
                      setDueDates,
                      !withTasks
                    )}
                  </FormGroup>
                </FormGroup>
              </div>
            ) : (
              <LabeledField
                id={startId}
                label={t('newBoard.startFrom')}
                hint={
                  template
                    ? t('newBoard.fromTemplate', {
                        smart_count: template.openTasks
                      })
                    : preset && t(`newBoard.presetHints.${preset}`)
                }
              >
                <TextField
                  id={startId}
                  select
                  fullWidth
                  value={start}
                  onChange={event => {
                    setPicked(event.target.value)
                  }}
                  slotProps={{
                    select: { native: true },
                    htmlInput: { 'aria-describedby': hintId(startId) }
                  }}
                >
                  {BOARD_PRESETS.map(each => (
                    <option key={each} value={each}>
                      {t(`newBoard.presets.${each}`)}
                    </option>
                  ))}
                  {templates.length > 0 && (
                    <optgroup label={t('newBoard.templates')}>
                      {templates.map(board => (
                        <option key={board.id} value={board.id}>
                          {board.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </TextField>
              </LabeledField>
            )}
            {error && !prefixTaken && (
              <Typography role="alert" color="error">
                {t(copying ? 'copyBoard.failed' : 'newBoard.failed')}
              </Typography>
            )}
          </FormRows>
        </DialogContent>
        <Divider />
        <DialogActions>
          <Button variant="secondary" onClick={onClose}>
            {t('newBoard.cancel')}
          </Button>
          <Button
            type="submit"
            disabled={
              create.isPending ||
              !name.trim() ||
              (copying !== undefined && targets === undefined)
            }
          >
            {t(copying ? 'copyBoard.copy' : 'newBoard.create')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
