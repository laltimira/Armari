import React from 'react';
import { Menu, Sparkles, Camera, Plus } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { ActiveTab } from './Sidebar';

interface HeaderProps {
  activeTab: ActiveTab;
  onOpenMobileMenu: () => void;
  onOpenAddGarment: () => void;
  onOpenAiAnalysis: () => void;
  onGenerateOutfits: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onOpenMobileMenu,
  onOpenAddGarment,
  onOpenAiAnalysis,
  onGenerateOutfits,
}) => {
  const { t } = useI18n();

  const getTitle = () => {
    switch (activeTab) {
      case 'dashboard':
        return t.dashboard.title;
      case 'inventory':
        return t.inventory.title;
      case 'analysis':
        return t.analysis.title;
      case 'inspiration':
        return t.inspiration.title;
      case 'outfits':
        return t.outfits.title;
      case 'shopping':
        return t.shopping.title;
      case 'preferences':
        return t.preferences.title;
      default:
        return t.app.name;
    }
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-5 sm:px-8 py-4 bg-[#FAF8F5]/95 backdrop-blur-sm border-b border-[#E6DFD3]">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <button
          onClick={onOpenMobileMenu}
          className="p-2 text-[#5E564E] hover:text-[#1E1D1B] lg:hidden rounded-lg hover:bg-[#EFE9DF] shrink-0"
          aria-label="Obrir menú"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h2 className="font-editorial text-xl sm:text-3xl font-normal text-[#1E1D1B] truncate">
          {getTitle()}
        </h2>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onOpenAiAnalysis}
          className="hidden sm:flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#F3EFE8] text-[#1E1D1B] hover:bg-[#EAE2D6] border border-[#DDD4C6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
          <span>{t.nav.quickAnalyzeImage}</span>
        </button>

        <button
          onClick={onOpenAddGarment}
          className="hidden md:flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#F3EFE8] text-[#1E1D1B] hover:bg-[#EAE2D6] border border-[#DDD4C6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
          <span>{t.nav.quickAddGarment}</span>
        </button>

        <button
          onClick={onGenerateOutfits}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{t.nav.quickCreateOutfit}</span>
        </button>
      </div>
    </header>
  );
};
