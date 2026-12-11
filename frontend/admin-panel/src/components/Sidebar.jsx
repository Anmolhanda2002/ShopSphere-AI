import { NavLink } from 'react-router-dom';
import {
  BadgeCheck, Bell, BookOpen, Bot, Mic, Settings, FolderTree, LayoutDashboard, LayoutTemplate, Megaphone, MessagesSquare, Package, ScrollText,
  ShieldCheck, ShoppingCart, Star, Ticket, Undo2, Users, Warehouse,
} from 'lucide-react';
import { NAV } from '../constants';
import { hasPermission } from '../utils/format';

const ICONS = { BadgeCheck, Bell, BookOpen, Bot, Mic, Settings, FolderTree, LayoutDashboard, LayoutTemplate, Megaphone, MessagesSquare, Package, ScrollText, ShieldCheck, ShoppingCart, Star, Ticket, Undo2, Users, Warehouse };

/** Only modules the signed-in staff member has permission for are shown. */
export const visibleNav = (user) => NAV.filter((n) => hasPermission(user, n.perm));

export default function Sidebar({ user, onNavigate }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 p-3">
      {visibleNav(user).map((n) => {
        const Icon = ICONS[n.icon];
        return (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={onNavigate}
            className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
            {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
            {n.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
