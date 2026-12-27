import React from 'react';
import { useLocation } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { docsHref, docsPageForPath } from '../lib/docsLinks';

interface HelpLinkProps {
  /** Documentation page path, for example "user-guide/methods/". */
  page?: string;
  /** Visible label; the icon alone is used in tight toolbars. */
  label?: string;
  /** Force icon-only rendering even on wide viewports (e.g. collapsed icon rail). */
  iconOnly?: boolean;
  className?: string;
}

/**
 * Opens the page of the bundled documentation site that explains this screen.
 *
 * The docs ship inside the web image at /docs, so this works on an air-gapped
 * machine. Omit `page` to pick it from the current route.
 */
const HelpLink: React.FC<HelpLinkProps> = ({ page, label, iconOnly = false, className }) => {
  const location = useLocation();
  const target = page ?? docsPageForPath(location.pathname);
  const description = 'Open the documentation for this screen in a new tab';

  return (
    <a
      href={docsHref(target)}
      target="_blank"
      rel="noopener noreferrer"
      title={description}
      aria-label={description}
      className={
        className ??
        'inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
      }
    >
      <BookOpen className="w-4 h-4 shrink-0" />
      {!iconOnly && (label ? <span>{label}</span> : <span className="hidden lg:inline">Help</span>)}
    </a>
  );
};

export default HelpLink;
