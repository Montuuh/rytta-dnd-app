import { useState } from 'react'
import { ActionIcon, Button, Group, Menu, Select, Stack, Text, TextInput } from '@mantine/core'
import { Merge, MoreHorizontal, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { useChronicleWrites } from '../api'
import { fold, limits, type GroupField } from '../domain/chronicle'
import type { Person } from '../domain/chronicle'
import { useSaveFailed, useUndoNotice } from './feedback'

type Action = 'rename' | 'merge'

/** After a rename or merge the old group is gone: focus goes to the menu of the group it became. */
const focusGroup = (name: string) =>
  focusWhenReady(
    () =>
      document.querySelector<HTMLElement>(
        `.chr-group-head[data-group="${CSS.escape(name)}"] .chr-group-menu`,
      ),
    { leaving: '[role="dialog"]' },
  )

/**
 * G1 A: a place or a faction renamed, or merged into another, for everyone who has it at once
 * (DM only). Undo moves back exactly the people the change moved.
 */
export function GroupMenu({
  field,
  name,
  spellings,
  others,
}: {
  field: GroupField
  name: string
  /** M8: every spelling of this group the cast stores (case and accents apart). */
  spellings: readonly string[]
  /** The other places (or factions) in use, with how many people have each, to merge into. */
  others: readonly { name: string; count: number }[]
}) {
  const { t } = useTranslation()
  const escape = useMenuEscape()
  const [action, setAction] = useState<Action | null>(null)
  return (
    <>
      <Menu position="bottom-end" withinPortal {...escape.menu}>
        <Menu.Target>
          <ActionIcon
            {...escape.target}
            variant="subtle"
            color="gray"
            size={44}
            className="chr-group-menu"
            aria-label={t(`chronicles.groups.menu.${field}`, { name })}
          >
            <MoreHorizontal size={18} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<PenLine size={16} aria-hidden="true" />}
            onClick={() => setAction('rename')}
          >
            {t('chronicles.groups.rename')}
          </Menu.Item>
          {others.length > 0 && (
            <Menu.Item
              leftSection={<Merge size={16} aria-hidden="true" />}
              onClick={() => setAction('merge')}
            >
              {t(`chronicles.groups.merge.${field}`)}
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
      {action && (
        <GroupDialog
          action={action}
          field={field}
          name={name}
          spellings={spellings}
          others={others}
          onClose={() => setAction(null)}
        />
      )}
    </>
  )
}

function GroupDialog({
  action,
  field,
  name,
  spellings,
  others,
  onClose,
}: {
  action: Action
  field: GroupField
  name: string
  spellings: readonly string[]
  others: readonly { name: string; count: number }[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const [to, setTo] = useState(action === 'rename' ? name : '')
  const target = to.trim()
  // A rename that only changes case still applies, as it unifies the spellings.
  const unchanged = !target || (target === name && spellings.length === 1)
  const submit = async () => {
    if (unchanged) return onClose()
    try {
      // One rename per stored spelling, so the whole group moves; Undo puts each person back.
      const moved: { person: Person; from: string }[] = []
      for (const from of spellings) {
        if (from === target) continue
        const people = await writes.group.mutateAsync({ field, from, to: target })
        moved.push(...people.map((person) => ({ person, from })))
      }
      onClose()
      focusGroup(target)
      if (moved.length === 0) return
      undoNotice(
        t('chronicles.groups.done', { count: moved.length, from: name, to: target }),
        async () => {
          try {
            for (const from of new Set(moved.map((entry) => entry.from)))
              await writes.group.mutateAsync({
                field,
                from: target,
                to: from,
                only: moved.filter((entry) => entry.from === from).map((entry) => entry.person.id),
              })
            focusGroup(name)
          } catch (error) {
            failed(error)
          }
        },
      )
    } catch (error) {
      failed(error)
    }
  }
  const title =
    action === 'rename'
      ? t('chronicles.groups.renameTitle', { name })
      : t('chronicles.groups.mergeTitle', { name })
  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      centered
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Stack gap="md">
          {action === 'rename' ? (
            <TextInput
              label={t('chronicles.groups.newName')}
              value={to}
              maxLength={limits[field]}
              data-autofocus
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setTo(event.currentTarget.value)}
            />
          ) : (
            // M8: a merge goes into a group that exists, never a new spelling of one.
            <Select
              label={t(`chronicles.groups.into.${field}`)}
              data={others
                .filter((item) => fold(item.name) !== fold(name))
                .map((item) => ({ value: item.name, label: item.name }))}
              value={to || null}
              searchable
              allowDeselect={false}
              data-autofocus
              comboboxProps={{ withinPortal: true }}
              renderOption={({ option }) => (
                <span className="chr-suggest">
                  <span className="user-copy">{option.label}</span>
                  <Text component="span" size="sm" c="dimmed">
                    {others.find((item) => item.name === option.value)?.count}
                  </Text>
                </span>
              )}
              onChange={(value) => setTo(value ?? '')}
            />
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t('chronicles.add.cancel')}
            </Button>
            <Button type="submit" loading={writes.group.isPending} disabled={unchanged}>
              {action === 'rename'
                ? t('chronicles.groups.renameDo')
                : t('chronicles.groups.mergeDo')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
