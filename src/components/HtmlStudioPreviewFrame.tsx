import React, { useEffect, useRef } from 'react';

interface HtmlStudioPreviewFrameProps {
  srcDoc: string;
  devicePreview: 'desktop' | 'mobile';
  reloadKey: number;
  title: string;
  onNavigateInternalFile: (targetHref: string) => void;
}

export const HtmlStudioPreviewFrame = React.memo(function HtmlStudioPreviewFrame({
  srcDoc,
  devicePreview,
  reloadKey,
  title,
  onNavigateInternalFile,
}: HtmlStudioPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (
        event.data &&
        typeof event.data === 'object' &&
        event.data.type === 'HTML_NAVIGATE_PAGE' &&
        typeof event.data.targetFile === 'string'
      ) {
        onNavigateInternalFile(event.data.targetFile);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onNavigateInternalFile]);

  const isMobile = devicePreview === 'mobile';

  return (
    <div
      className={`w-full h-full min-h-0 overflow-auto touch-scroll flex ${
        isMobile ? 'justify-center items-stretch p-2 sm:p-4 bg-zinc-950' : 'justify-start items-stretch bg-zinc-950'
      }`}
    >
      <div
        className={`relative bg-white overflow-hidden shrink-0 transition-[max-width] duration-200 ${
          isMobile
            ? 'w-full max-w-[390px] h-full min-h-[420px] rounded-xl border border-zinc-700/80 shadow-lg'
            : 'w-full min-w-[768px] lg:min-w-0 h-full min-h-[420px]'
        }`}
      >
        <iframe
          ref={iframeRef}
          key={reloadKey}
          srcDoc={srcDoc}
          title={title || 'Website Preview'}
          className="block w-full h-full border-0 bg-white"
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
        />
      </div>
    </div>
  );
});
