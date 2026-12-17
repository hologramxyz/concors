import {
  Copy,
  Download,
  FilePlus2,
  ArrowRight,
  FolderPlus,
  MessageSquarePlus,
  Pencil,
  ExternalLink,
  Trash2,
  type LucideIcon,
} from "lucide-react";

export interface FileMenuItem {
  label: string;
  icon: LucideIcon;
  keys?: string;
  disabled?: boolean;
  destructive?: boolean;
  run(): void;
}
export const menuIcons = {
  open: ExternalLink,
  enter: ArrowRight,
  chat: MessageSquarePlus,
  copy: Copy,
  download: Download,
  newFile: FilePlus2,
  newFolder: FolderPlus,
  rename: Pencil,
  remove: Trash2,
};
