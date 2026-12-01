import React from 'react';
import {
  Home,
  Shirt,
  BarChart3,
  Compass,
  Sparkles,
  ShoppingBag,
  SlidersHorizontal,
  Plus,
  Camera,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Cloud,
  LogOut,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { useFirebase } from '../context/FirebaseContext';
import { isDevPreviewOrigin } from '../services/firestoreSync';

export type ActiveTab =
  | 'dashboard'
  | 'inventory'
  | 'analysis'
  | 'inspiration'
  | 'outfits'
  | 'shopping'
  | 'preferences';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  isOpen: boolean;
  onClose: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenAddGarment: () => void;
  onOpenAiAnalysis: () => void;
  garmentsCount: number;
  outfitsCount: number;
  shoppingCount: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isOpen,
  onClose,
  isCollapsed,
  onToggleCollapse,
  onOpenAddGarment,
  onOpenAiAnalysis,
  garmentsCount,
  outfitsCount,
  shoppingCount,
}) => {
  const { t } = useI18n();
  const { user, signInWithGoogle, signOut } = useFirebase();

  const navItems: {
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { id: 'dashboard', label: t.nav.dashboard, icon: Home },
    { id: 'inventory', label: t.nav.inventory, icon: Shirt, count: garmentsCount },
    { id: 'analysis', label: t.nav.analysis, icon: BarChart3 },
    { id: 'inspiration', label: t.nav.inspiration, icon: Compass },
    { id: 'outfits', label: t.nav.outfits, icon: Sparkles, count: outfitsCount },
    { id: 'shopping', label: t.nav.shoppingList, icon: ShoppingBag, count: shoppingCount },
    { id: 'preferences', label: t.nav.preferences, icon: SlidersHorizontal },
  ];

  const collapseLabel = isCollapsed
    ? 'Expandir barra lateral'
    : 'Col·lapsar barra lateral';

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col bg-[#F6F2EC] border-r border-[#E4DDD2] transition-all duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } ${isCollapsed ? 'w-68 lg:w-20' : 'w-68'}`}
      >
        {/* Editorial Brand Wordmark + Collapse Button */}
        <div
          className={`flex items-center border-b border-[#E4DDD2] ${
            isCollapsed
              ? 'px-6 py-6 justify-between lg:px-0 lg:py-5 lg:flex-col lg:gap-2.5 lg:justify-center'
              : 'px-6 py-6 justify-between'
          }`}
        >
          <div className={`min-w-0 ${isCollapsed ? 'lg:text-center' : ''}`}>
            {isCollapsed ? (
              <>
                <div className="lg:hidden min-w-0">
                  <h1 className="font-editorial text-2xl font-medium tracking-wide text-[#1E1D1B] truncate">
                    MY CAPSULE
                  </h1>
                  <span className="font-editorial text-xs italic tracking-[0.22em] text-[#7A7167] block truncate">
                    WARDROBE
                  </span>
                </div>
                <span className="hidden lg:block font-editorial text-lg font-medium tracking-widest text-[#1E1D1B]">
                  MCW
                </span>
              </>
            ) : (
              <>
                <h1 className="font-editorial text-2xl font-medium tracking-wide text-[#1E1D1B] truncate">
                  MY CAPSULE
                </h1>
                <span className="font-editorial text-xs italic tracking-[0.22em] text-[#7A7167] block truncate">
                  WARDROBE
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapseLabel}
            aria-label={collapseLabel}
            className="hidden lg:inline-flex p-1.5 text-[#6D655C] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#6D655C] hover:text-[#1E1D1B] lg:hidden rounded-lg shrink-0"
            aria-label="Tancar menú"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Direct Intake Actions */}
        <div
          className={`pt-5 pb-3 gap-2 ${
            isCollapsed
              ? 'px-5 grid grid-cols-2 lg:px-3 lg:flex lg:flex-col'
              : 'px-5 grid grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onOpenAiAnalysis();
              onClose();
            }}
            title={t.nav.quickAnalyzeImage}
            className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium rounded-lg bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#363430] transition-colors min-w-0 cursor-pointer ${
              isCollapsed ? 'px-2.5 lg:px-0 lg:w-full' : 'px-2.5'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className={`truncate ${isCollapsed ? 'lg:hidden' : ''}`}>
              {t.nav.quickAnalyzeImage}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenAddGarment();
              onClose();
            }}
            title={t.nav.quickAddGarment}
            className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium rounded-lg bg-[#FAF8F5] text-[#1E1D1B] hover:bg-[#EDE6DB] border border-[#DDD4C6] transition-colors min-w-0 cursor-pointer ${
              isCollapsed ? 'px-2.5 lg:px-0 lg:w-full' : 'px-2.5'
            }`}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className={`truncate ${isCollapsed ? 'lg:hidden' : ''}`}>
              {t.nav.quickAddGarment}
            </span>
          </button>
        </div>

        {/* Strictly 6 Main Sections */}
        <nav
          className={`flex-1 py-3 space-y-1 overflow-y-auto ${
            isCollapsed ? 'px-4 lg:px-2.5' : 'px-4'
          }`}
          aria-label="Navegació principal"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                type="button"
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  onClose();
                }}
                title={isCollapsed ? `${item.label}${item.count !== undefined ? ` (${item.count})` : ''}` : undefined}
                className={`w-full flex items-center py-2.5 rounded-lg text-xs transition-colors cursor-pointer min-w-0 ${
                  isCollapsed ? 'justify-between px-3.5 lg:justify-center lg:px-0' : 'justify-between px-3.5'
                } ${
                  isActive
                    ? 'bg-[#EAE2D6] text-[#1E1D1B] font-semibold'
                    : 'text-[#625A51] hover:bg-[#EFE9DF] hover:text-[#1E1D1B] font-medium'
                }`}
              >
                <span className={`flex items-center gap-3 min-w-0 flex-1 ${isCollapsed ? 'lg:gap-0 lg:flex-none' : ''}`}>
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#78634B]' : 'text-[#8C8378]'
                    }`}
                  />
                  <span className={`truncate text-left ${isCollapsed ? 'lg:hidden' : ''}`}>
                    {item.label}
                  </span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`text-[11px] text-[#7D746A] font-mono tabular-nums pl-2 shrink-0 ${
                      isCollapsed ? 'lg:hidden' : ''
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Cloud Sync Footer */}
        <div className={`py-4 border-t border-[#E4DDD2] ${isCollapsed ? 'px-5 lg:px-2.5' : 'px-5'}`}>
          {user ? (
            <div
              className={`flex items-center gap-2 ${
                isCollapsed ? 'justify-between lg:justify-center' : 'justify-between'
              }`}
            >
              <div className={`flex items-center gap-2 min-w-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
                <Cloud className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                <span className="text-[11px] text-[#3D3833] font-medium truncate">
                  {user.email || user.displayName || 'Google'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                title="Tancar sessió"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#6B6258] hover:text-[#9C3B2E] hover:bg-[#FBEBE8] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className={isCollapsed ? 'lg:hidden' : ''}>Sortir</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              title={
                isDevPreviewOrigin()
                  ? 'Connectar amb Google per bolcar producció (només lectura)'
                  : 'Connectar amb Google per sincronitzar'
              }
              className={`w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EDE6DB] transition-colors cursor-pointer min-w-0 ${
                isCollapsed ? 'px-2 lg:px-0' : 'px-3'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
              <span className={`truncate ${isCollapsed ? 'lg:hidden' : ''}`}>
                {isDevPreviewOrigin() ? 'Bolcar de producció' : 'Sincronitzar amb Google'}
              </span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
};

