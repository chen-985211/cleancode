import AddSquareIcon from '@hugeicons/core-free-icons/AddSquareIcon'
import Archive03Icon from '@hugeicons/core-free-icons/Archive03Icon'
import ArrowDown01Icon from '@hugeicons/core-free-icons/ArrowDown01Icon'
import ArrowUp01Icon from '@hugeicons/core-free-icons/ArrowUp01Icon'
import Cancel01Icon from '@hugeicons/core-free-icons/Cancel01Icon'
import Folder01Icon from '@hugeicons/core-free-icons/Folder01Icon'
import FolderOpenIcon from '@hugeicons/core-free-icons/FolderOpenIcon'
import LaptopMinimalIcon from '@hugeicons/core-free-icons/LaptopMinimalIcon'
import MoreHorizontalIcon from '@hugeicons/core-free-icons/MoreHorizontalIcon'
import Pin02Icon from '@hugeicons/core-free-icons/Pin02Icon'
import PinIcon from '@hugeicons/core-free-icons/PinIcon'
import PinOffIcon from '@hugeicons/core-free-icons/PinOffIcon'
import PlusIcon from '@hugeicons/core-free-icons/PlusIcon'
import Search01Icon from '@hugeicons/core-free-icons/Search01Icon'
import Tick02Icon from '@hugeicons/core-free-icons/Tick02Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { GitBranchIcon } from '@phosphor-icons/react/dist/csr/GitBranch'
import type { ComponentProps } from 'react'

const icons = {
  computer: LaptopMinimalIcon,
  folder: Folder01Icon,
  folderOpen: FolderOpenIcon,
  newWorkspace: AddSquareIcon,
  archive: Archive03Icon,
  pinned: Pin02Icon,
  pin: PinIcon,
  unpin: PinOffIcon,
  remove: Cancel01Icon,
  add: PlusIcon,
  search: Search01Icon,
  more: MoreHorizontalIcon,
  check: Tick02Icon,
  down: ArrowDown01Icon,
  up: ArrowUp01Icon
}

type Props = Pick<ComponentProps<typeof HugeiconsIcon>, 'className' | 'ref' | 'style'> & {
  readonly name: keyof typeof icons | 'branch'
  readonly size?: number
}

export function ProjectSidebarIcon({ name, size = 16, ...props }: Props) {
  if (name === 'branch') return <GitBranchIcon {...props} size={size} aria-hidden="true" />

  // Keep the small chevrons and check marks readable at 12–14 px.
  const emphasis = name === 'down' || name === 'up' || name === 'check'
  return (
    <HugeiconsIcon
      {...props}
      icon={icons[name]}
      size={size}
      absoluteStrokeWidth
      strokeWidth={emphasis ? 1.5 : 1.25}
      aria-hidden="true"
    />
  )
}
