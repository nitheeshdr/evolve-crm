'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, LogOut, PanelLeft, Plus, Search, Sparkle } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import { NAV_EVOLVE, NAV_MAIN, NAV_SETTINGS, type NavItem } from '@/lib/nav';
import { cx } from '@/components/ui';

type Org = { id: string; name: string };

function NavLink({ item, active, collapsed, onNavigate }: { item: NavItem; active: boolean; collapsed: boolean; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex h-8 items-center gap-2.5 rounded-ctl px-2 text-sm transition-colors duration-150',
        active ? 'bg-press font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink',
        collapsed && 'justify-center px-0',
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

function WorkspaceSwitcher({ org, orgs, collapsed }: { org: Org; orgs: Org[]; collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  async function switchTo(id: string) {
    setOpen(false);
    if (id === org.id) return;
    await authClient.organization.setActive({ organizationId: id });
    router.refresh();
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cx('flex h-10 w-full items-center gap-2 rounded-ctl px-2 text-left hover:bg-hover', collapsed && 'justify-center px-0')}
        aria-haspopup="menu" aria-expanded={open}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-ink text-xs font-semibold text-paper">
          {org.name.slice(0, 1).toUpperCase()}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{org.name}</span>
            <ChevronsUpDown className="size-3.5 text-ink-4" />
          </>
        )}
      </button>
      {open && (
        <div role="menu" className="absolute top-11 left-0 z-50 w-60 rounded-card border border-line bg-raised p-1.5 shadow-pop">
          <p className="px-2 py-1 text-xs text-ink-4">Workspaces</p>
          {orgs.map((o) => (
            <button key={o.id} role="menuitem" onClick={() => switchTo(o.id)}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-hover">
              <span className="flex-1 truncate text-left">{o.name}</span>
              {o.id === org.id && <Check className="size-3.5" />}
            </button>
          ))}
          <div className="my-1 h-px bg-line" />
          <Link href="/onboarding" role="menuitem" className="flex h-8 items-center gap-2 rounded-md px-2 text-sm text-ink-2 hover:bg-hover">
            <Plus className="size-3.5" /> New workspace
          </Link>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ org, orgs, user, addonPages = [] }: { org: Org; orgs: Org[]; user: { name: string; email: string }; addonPages?: { label: string; href: string }[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem('sidebar') === 'collapsed'); } catch { /* storage unavailable */ }
  }, []);

  function toggle() {
    setCollapsed((v) => {
      try { localStorage.setItem('sidebar', v ? 'open' : 'collapsed'); } catch { /* ignore */ }
      return !v;
    });
  }

  async function signOut() {
    await authClient.signOut();
    router.replace('/login');
    router.refresh();
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const close = () => setMobileOpen(false);

  const body = (c: boolean) => (
    <div className="flex h-full flex-col gap-1 p-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1"><WorkspaceSwitcher org={org} orgs={orgs} collapsed={c} /></div>
        {!c && (
          <button onClick={toggle} className="hidden size-8 items-center justify-center rounded-ctl text-ink-3 hover:bg-hover md:flex" aria-label="Collapse sidebar">
            <PanelLeft className="size-4" />
          </button>
        )}
      </div>
      {c && (
        <button onClick={toggle} className="mx-auto flex size-8 items-center justify-center rounded-ctl text-ink-3 hover:bg-hover" aria-label="Expand sidebar">
          <PanelLeft className="size-4" />
        </button>
      )}
      <button onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
        className={cx('mt-1 flex h-8 items-center gap-2.5 rounded-ctl px-2 text-sm text-ink-3 hover:bg-hover hover:text-ink', c && 'justify-center px-0')}
        title="Search (⌘K)">
        <Search className="size-4 shrink-0" strokeWidth={1.75} />
        {!c && <><span className="flex-1 text-left">Search</span><kbd className="rounded border border-line px-1 text-[10px] text-ink-4">⌘K</kbd></>}
      </button>
      <nav className="mt-1 flex flex-col gap-0.5" aria-label="Main">
        {NAV_MAIN.map((i) => <NavLink key={i.key} item={i} active={isActive(i.href)} collapsed={c} onNavigate={close} />)}
      </nav>
      <div className="my-2 h-px bg-line" />
      <NavLink item={NAV_EVOLVE} active={isActive(NAV_EVOLVE.href)} collapsed={c} onNavigate={close} />
      {addonPages.map((p) => (
        <NavLink key={p.href} item={{ key: p.href, label: p.label, href: p.href, icon: Sparkle, phase: 4, description: '' }}
          active={isActive(p.href)} collapsed={c} onNavigate={close} />
      ))}
      <div className="flex-1" />
      <NavLink item={NAV_SETTINGS} active={isActive(NAV_SETTINGS.href)} collapsed={c} onNavigate={close} />
      <div className={cx('flex items-center gap-2 rounded-ctl px-2 py-1.5', c && 'justify-center px-0')}>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-hover text-xs font-semibold text-ink-2">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        {!c && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{user.name}</p>
            <p className="truncate text-xs text-ink-4">{user.email}</p>
          </div>
        )}
        {!c && (
          <button onClick={signOut} className="flex size-7 items-center justify-center rounded-ctl text-ink-3 hover:bg-hover" aria-label="Sign out" title="Sign out">
            <LogOut className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-side px-3 md:hidden">
        <button onClick={() => setMobileOpen(true)} className="flex size-8 items-center justify-center rounded-ctl hover:bg-hover" aria-label="Open menu">
          <PanelLeft className="size-4" />
        </button>
        <span className="truncate text-sm font-semibold">{org.name}</span>
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={close} />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-side shadow-pop">{body(false)}</aside>
        </div>
      )}
      {/* Desktop */}
      <aside className={cx('sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-side transition-[width] duration-200 md:block', collapsed ? 'w-[52px]' : 'w-[240px]')}>
        {body(collapsed)}
      </aside>
    </>
  );
}
