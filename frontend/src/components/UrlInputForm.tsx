"use client";

import { ArrowRight, Clipboard, Link2, LoaderCircle, X } from "lucide-react";
import { type FormEvent, type RefObject, useState } from "react";

import { PLATFORMS, type PlatformType } from "@/lib/platforms";

interface UrlInputFormProps {
  inputRef: RefObject<HTMLInputElement | null>;
  url: string;
  platform: PlatformType | null;
  loading: boolean;
  error: string | null;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function UrlInputForm({
  inputRef, url, platform, loading, error, onChange, onSubmit,
}: UrlInputFormProps) {
  const [pasteError, setPasteError] = useState(false);

  function changeUrl(value: string) {
    setPasteError(false);
    onChange(value);
  }

  async function handlePaste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) changeUrl(text.trim());
      else setPasteError(true);
    } catch {
      setPasteError(true);
    }
    inputRef.current?.focus();
  }

  return (
    <form className="url-form" onSubmit={onSubmit} noValidate>
      <label htmlFor="media-url-input">Media link</label>
      <div className="url-form-controls">
        <div className="url-field">
          <Link2 size={19} aria-hidden="true" />
          <input
            id="media-url-input"
            ref={inputRef}
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={2048}
            placeholder={platform ? PLATFORMS[platform].placeholder : "https://…"}
            value={url}
            onChange={(event) => changeUrl(event.target.value)}
            disabled={loading}
            aria-invalid={!!error}
            aria-describedby={error ? "url-error" : pasteError ? "paste-error" : undefined}
            required
          />
          {url ? (
            <button
              type="button"
              className="input-action"
              onClick={() => {
                changeUrl("");
                inputRef.current?.focus();
              }}
              disabled={loading}
              aria-label="Clear link"
            >
              <X size={17} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="input-action" onClick={handlePaste}>
              <Clipboard size={15} aria-hidden="true" /> Paste
            </button>
          )}
        </div>
        <button type="submit" className="primary-button" disabled={loading || !url.trim()}>
          {loading ? "Fetching…" : "Fetch media"}
          {loading ? (
            <LoaderCircle size={17} className="spinner" aria-hidden="true" />
          ) : (
            <ArrowRight size={17} aria-hidden="true" />
          )}
        </button>
      </div>
      {pasteError && (
        <p className="form-hint" id="paste-error" role="status">
          Paste the link into the field using your keyboard or context menu.
        </p>
      )}
    </form>
  );
}
