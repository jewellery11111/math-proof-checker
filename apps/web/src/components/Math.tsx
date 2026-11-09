import katex from 'katex';
import { useMemo } from 'react';

export function Math({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = useMemo(
    () => katex.renderToString(tex, { throwOnError: false, displayMode: display }),
    [tex, display],
  );
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
