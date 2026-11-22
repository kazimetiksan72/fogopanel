'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDropzone } from 'react-dropzone';

type Props = { agencyName: string; logoUrl?: string; disabled: boolean; onChange: (file: File | null) => void };

export default function AgencyLogoPicker({ agencyName, logoUrl, disabled, onChange }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const onDrop = useCallback((files: File[]) => {
    const nextFile = files[0];
    if (!nextFile) return;
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
    setError('');
    onChange(nextFile);
  }, [onChange]);

  const { getRootProps, getInputProps, isDragActive, isDragReject } = useDropzone({
    onDrop,
    onDropRejected: () => setError('JPG, PNG veya WebP biçiminde, en fazla 10 MB bir görsel seçin.'),
    accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] },
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024,
    multiple: false,
    disabled,
  });

  function clearSelection() {
    setFile(null);
    setPreviewUrl('');
    setError('');
    onChange(null);
  }

  const displayedLogo = previewUrl || logoUrl;
  return <div className="agency-logo-field">
    <label>Acente Logosu</label>
    {displayedLogo ? <div className="agency-logo-preview">
      <img src={displayedLogo} alt={`${agencyName} acente logosu önizlemesi`} />
      <div><strong>{file?.name || 'Mevcut logo'}</strong><span>{file ? 'Yeni logo kaydedilmek üzere seçildi.' : 'Bu logo şu anda acente kaydında kullanılıyor.'}</span></div>
      {file && <button type="button" className="agency-logo-clear" onClick={clearSelection} disabled={disabled}>Seçimi kaldır</button>}
    </div> : null}
    <div {...getRootProps({ className: `agency-logo-dropzone${isDragActive ? ' drag-active' : ''}${isDragReject ? ' drag-reject' : ''}`, role: 'button', 'aria-label': 'Acente logosu seç veya sürükleyip bırak' })}>
      <input {...getInputProps({ 'aria-label': 'Acente logosu' })} />
      <span className="agency-logo-upload-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m0 0L8 8m4-4 4 4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg></span>
      <strong>{isDragActive ? 'Logoyu buraya bırakın' : displayedLogo ? 'Yeni logo sürükleyin veya seçin' : 'Logoyu sürükleyin veya seçin'}</strong>
      <span>JPG, PNG veya WebP · En fazla 10 MB</span>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
