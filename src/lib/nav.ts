import {
  LayoutDashboard, Users, Building2, Magnet, Kanban, CalendarCheck, FileText,
  LifeBuoy, ChartColumn, Sparkles, Settings, type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  phase: number;      // delivery phase in docs/PHASES.md
  description: string;
};

export const NAV_MAIN: NavItem[] = [
  { key: 'dashboard', label: 'Home', href: '/dashboard', icon: LayoutDashboard, phase: 1, description: 'Your pipeline, tasks and activity at a glance.' },
  { key: 'contacts', label: 'Contacts', href: '/contacts', icon: Users, phase: 2, description: 'People you do business with, with a full activity timeline.' },
  { key: 'companies', label: 'Companies', href: '/companies', icon: Building2, phase: 2, description: 'Accounts with their contacts, deals and history.' },
  { key: 'leads', label: 'Leads', href: '/leads', icon: Magnet, phase: 2, description: 'Capture, score and convert new leads.' },
  { key: 'deals', label: 'Deals', href: '/deals', icon: Kanban, phase: 2, description: 'Your sales pipeline as a drag-and-drop board.' },
  { key: 'activities', label: 'Activities', href: '/activities', icon: CalendarCheck, phase: 2, description: 'Tasks, calls, meetings and notes.' },
  { key: 'quotes', label: 'Quotes', href: '/quotes', icon: FileText, phase: 3, description: 'Products, quotes, discounts and GST.' },
  { key: 'tickets', label: 'Tickets', href: '/tickets', icon: LifeBuoy, phase: 3, description: 'Support cases with priority and SLA.' },
  { key: 'reports', label: 'Reports', href: '/reports', icon: ChartColumn, phase: 3, description: 'Funnel, win rate, revenue and team performance.' },
];

export const NAV_EVOLVE: NavItem = {
  key: 'studio', label: 'Evolve Studio', href: '/studio', icon: Sparkles, phase: 4,
  description: 'Describe a feature in plain language and get it built for your workspace only.',
};

export const NAV_SETTINGS: NavItem = {
  key: 'settings', label: 'Settings', href: '/settings', icon: Settings, phase: 1, description: 'Workspace, appearance and team.',
};

export const ALL_NAV = [...NAV_MAIN, NAV_EVOLVE, NAV_SETTINGS];
