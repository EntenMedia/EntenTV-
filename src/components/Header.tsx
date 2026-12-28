import {Menu, X} from 'lucide-react';
import {useState} from 'react';

export type NavSection = 'live' | 'sendungen' | 'programm' | 'merkliste' | 'anmeldung';

interface HeaderProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onWatchNow: () => void;
}

const NAV_ITEMS: {id: NavSection; label: string}[] = [
  {id: 'live', label: 'Live'},
  {id: 'sendungen', label: 'Sendungen'},
  {id: 'programm', label: 'Programm'},
  {id: 'merkliste', label: 'Merkliste'},
  {id: 'anmeldung', label: 'Anmeldung'},
];

export function Header({activeSection, onNavigate, onWatchNow}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLinkClick = (section: NavSection) => {
    setMobileMenuOpen(false);
    onNavigate(section);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/8 bg-[#0B0E11]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-6 lg:px-10">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({top: 0, behavior: 'smooth'});
            setMobileMenuOpen(false);
          }}
          className="font-display text-xl font-bold tracking-tight text-[#E8EDF2] whitespace-nowrap shrink-0 transition-colors hover:text-[#F2B705]"
        >
          EntenTV
        </a>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav
          aria-label="Hauptnavigation"
          className="hidden items-center gap-7 text-sm font-medium text-[#98A4B3] md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLinkClick(item.id)}
                className={`relative cursor-pointer py-1 whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'text-[#E8EDF2]'
                    : 'text-[#98A4B3] hover:text-[#E8EDF2]'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute right-0 -bottom-[2px] left-0 h-[1.5px] bg-[#F2B705] transition-opacity duration-200 ${
                    isActive ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action (+ mobile menu trigger only on small screens) */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onWatchNow}
            className="hidden cursor-pointer rounded-lg bg-[#F2B705] px-4 py-2 text-sm font-semibold text-[#0B0E11] whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#F7C733] sm:inline-flex"
          >
            Jetzt ansehen
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Menü schließen' : 'Menü öffnen'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-white/10 text-[#E8EDF2] transition-colors hover:bg-white/5 md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="border-t border-white/8 bg-[#0B0E11] px-6 py-4 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLinkClick(item.id)}
                className={`flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-left text-base font-medium transition-colors ${
                  activeSection === item.id
                    ? 'bg-white/6 text-[#F2B705]'
                    : 'text-[#E8EDF2] hover:bg-white/4'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onWatchNow();
              }}
              className="mt-3 min-h-11 cursor-pointer rounded-lg bg-[#F2B705] px-4 py-2.5 text-center text-sm font-semibold text-[#0B0E11] transition-colors hover:bg-[#F7C733]"
            >
              Jetzt ansehen
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
