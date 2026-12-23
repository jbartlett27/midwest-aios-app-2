import React, { useEffect, useState } from 'react';
import { isStaffFile, openableUrl } from './staffFiles.js';

// A picture or PDF shown inside the app. It asks for a working address first when the file is private.
export function StaffFile({ url, as: Tag, ...rest }) {
  const [at, setAt] = useState({ url: '', src: '', error: '' });
  useEffect(() => {
    let live = true;
    openableUrl(url).then((src) => live && setAt({ url, src, error: '' }), (e) => live && setAt({ url, src: '', error: e.message }));
    return () => { live = false; };
  }, [url]);
  const src = isStaffFile(url) ? (at.url === url ? at.src : '') : url;
  if (src) return <Tag src={src} {...rest} />;
  return <div role="status" style={{ padding: 40, textAlign: 'center', color: '#a3a3a3', fontSize: 13 }}>{at.url === url && at.error ? at.error : 'Opening file...'}</div>;
}
