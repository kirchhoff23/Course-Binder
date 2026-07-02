import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { CourseSection, StorageInfo } from "./shared/types";

type LibraryStatus = "Bulundu" | "Eksik" | "Yeniden bağlandı";

type DocumentLibraryEntry = {
  id: number;
  course_id: number;
  section_type: CourseSection;
  original_file_name: string;
  stored_file_path: string;
  created_at: string;
  course_name: string;
  file_status: LibraryStatus;
  resolved_file_path: string | null;
  last_checked_at: string;
};

type LibraryFilter = "all" | "missing" | "found";

const sectionLabels: Record<CourseSection, string> = {
  lecture: "Ders",
  exercise: "Alıştırma",
  exam_prep: "Sınav hazırlık"
};

function dateTimeLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function FileLibrary({
  onError,
  onSuccess
}: {
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}) {
  const [entries, setEntries] = useState<DocumentLibraryEntry[]>([]);
  const [sourceFolderPath, setSourceFolderPath] = useState("");
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [summary, setSummary] = useState<{ foundCount: number; missingCount: number; checkedAt: string } | null>(null);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [isRelinking, setIsRelinking] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const loadLibrary = useCallback(async () => {
    setLoadingLibrary(true);
    const [loadedEntries, folderPath, info] = await Promise.all([
      window.courseBinder.listDocumentLibrary() as Promise<DocumentLibraryEntry[]>,
      window.courseBinder.getSetting("source_pdf_folder_path") as Promise<string | null>,
      window.courseBinder.getStorageInfo() as Promise<StorageInfo>
    ]);
    setEntries(loadedEntries);
    setSourceFolderPath(folderPath ?? "");
    setStorageInfo(info);
    setLoadingLibrary(false);
  }, []);

  useEffect(() => {
    loadLibrary().catch((error) => {
      setLoadingLibrary(false);
      onError(error instanceof Error ? error.message : "Dosya kütüphanesi yüklenemedi.");
    });
  }, [loadLibrary, onError]);

  const visibleEntries = useMemo(() => {
    if (filter === "missing") return entries.filter((entry) => entry.file_status === "Eksik");
    if (filter === "found") return entries.filter((entry) => entry.file_status !== "Eksik");
    return entries;
  }, [entries, filter]);

  const totals = useMemo(() => ({
    total: entries.length,
    found: entries.filter((entry) => entry.file_status !== "Eksik").length,
    missing: entries.filter((entry) => entry.file_status === "Eksik").length,
    checkedAt: entries[0]?.last_checked_at ?? summary?.checkedAt ?? null
  }), [entries, summary?.checkedAt]);

  async function chooseFolder() {
    try {
      const selected = await window.courseBinder.chooseSourcePdfFolder() as string | null;
      if (!selected) return;
      await window.courseBinder.setSetting("source_pdf_folder_path", selected);
      setSourceFolderPath(selected);
      const result = await window.courseBinder.relinkDocumentsFromSourceFolder() as {
        foundCount: number;
        missingCount: number;
        checkedAt: string;
      };
      setSummary(result);
      await loadLibrary();
      onSuccess("Dosyalar yeniden bağlandı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Klasör seçilemedi.");
    }
  }

  async function relink() {
    try {
      setIsRelinking(true);
      const result = await window.courseBinder.relinkDocumentsFromSourceFolder() as {
        foundCount: number;
        missingCount: number;
        checkedAt: string;
      };
      setSummary(result);
      await loadLibrary();
      onSuccess("Dosya taraması tamamlandı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Dosyalar yeniden bağlanamadı.");
    } finally {
      setIsRelinking(false);
    }
  }

  async function exportPackage() {
    try {
      setIsExporting(true);
      const result = await window.courseBinder.exportPortablePackage() as {
        canceled: boolean;
        packageDir?: string;
        includedCount?: number;
        missingCount?: number;
      };
      if (result.canceled) return;
      const includedCount = result.includedCount ?? 0;
      const missingCount = result.missingCount ?? 0;
      const location = result.packageDir ?? "Seçilen klasör";
      onSuccess(`Paylaşım paketi oluşturuldu. ${includedCount} PDF eklendi, ${missingCount} PDF eksik. Konum: ${location}`);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Paylaşım paketi oluşturulamadı.");
    } finally {
      setIsExporting(false);
    }
  }

  async function importPackage() {
    const confirmed = window.confirm("Mevcut veritabanı değiştirilecek. Devam etmek istiyor musun?");
    if (!confirmed) return;
    try {
      setIsImporting(true);
      const result = await window.courseBinder.importPortablePackage() as {
        canceled: boolean;
        relinkedCount?: number;
        missingCount?: number;
      };
      if (result.canceled) return;
      const relinkedCount = result.relinkedCount ?? 0;
      const missingCount = result.missingCount ?? 0;
      onSuccess(`Paylaşım paketi içe aktarıldı. ${relinkedCount} PDF bağlandı, ${missingCount} PDF eksik.`);
      window.location.reload();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Paylaşım paketi içe aktarılamadı.");
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <section className="file-library">
      <div className="file-library-header">
        <div>
          <h3>Dosya Kütüphanesi</h3>
          <p>
            Bu ekran, CourseBinder verilerini başka bir bilgisayarda kullanmak için PDF dosyalarını yeniden bağlamanı sağlar.
            PDF dosyalarını aynı isimlerle seçtiğin kaynak klasöre koyarsan uygulama onları otomatik bulur.
          </p>
        </div>
        <div className="file-library-actions">
          <button type="button" className="primary" disabled={!storageInfo || isExporting} onClick={() => void exportPackage()}>
            {isExporting ? "Paket hazırlanıyor..." : "Paylaşım paketi oluştur"}
          </button>
          <button type="button" disabled={isImporting} onClick={() => void importPackage()}>
            {isImporting ? "Paket içe aktarılıyor..." : "Paylaşım paketini içe aktar"}
          </button>
        </div>
      </div>

      <div className="file-library-summary top">
        <strong>Toplam PDF: {totals.total}</strong>
        <span>Bulunan: {totals.found}</span>
        <span>Eksik: {totals.missing}</span>
        <span>Kaynak klasör: {sourceFolderPath || "-"}</span>
        <small>Son yeniden bağlama zamanı: {totals.checkedAt ? dateTimeLabel(totals.checkedAt) : "-"}</small>
      </div>

      <div className="file-library-toolbar">
        <label className="file-library-source">
          Kaynak PDF klasörü
          <div className="file-library-source-row">
            <input value={sourceFolderPath} readOnly placeholder="Henüz seçilmedi" />
            <button type="button" onClick={() => void chooseFolder()}>Klasör seç</button>
          </div>
        </label>
        <button type="button" className="primary" disabled={!sourceFolderPath || isRelinking} onClick={() => void relink()}>
          {isRelinking ? "Dosyalar taranıyor..." : "Dosyaları yeniden bağla"}
        </button>
      </div>

      {summary && (
        <div className="file-library-summary">
          <strong>{summary.foundCount} dosya bulundu</strong>
          <span>{summary.missingCount} dosya eksik</span>
          <small>Son kontrol: {dateTimeLabel(summary.checkedAt)}</small>
        </div>
      )}

      {storageInfo && (
        <div className="file-library-helper-actions">
          <button type="button" onClick={() => void window.courseBinder.openPath(storageInfo.databasePath, "file")}>
            Veritabanı konumunu göster
          </button>
          <button type="button" onClick={() => void window.courseBinder.openPath(storageInfo.pdfRoot, "directory")}>
            PDF klasörünü aç
          </button>
        </div>
      )}

      <div className="file-library-filters">
        <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
          Gerekli dosyalar
        </button>
        <button type="button" className={filter === "missing" ? "active" : ""} onClick={() => setFilter("missing")}>
          Eksik dosyalar
        </button>
        <button type="button" className={filter === "found" ? "active" : ""} onClick={() => setFilter("found")}>
          Bulunan dosyalar
        </button>
      </div>

      <div className="file-library-list">
        {loadingLibrary && <div className="inline-state">Dosya kütüphanesi taranıyor...</div>}
        {visibleEntries.map((entry) => (
          <article key={entry.id} className={entry.file_status === "Eksik" ? "file-library-item missing" : "file-library-item"}>
            <div className="file-library-item-header">
              <strong>{entry.original_file_name}</strong>
              <span className={`status-badge ${entry.file_status === "Eksik" ? "missing" : entry.file_status === "Yeniden bağlandı" ? "relinked" : "found"}`}>
                {entry.file_status}
              </span>
            </div>
            <div className="file-library-item-grid">
              <span>Ders</span>
              <strong>{entry.course_name}</strong>
              <span>Bölüm</span>
              <strong>{sectionLabels[entry.section_type]}</strong>
              <span>Mevcut yol</span>
              <code>{entry.stored_file_path}</code>
              <span>Çözülen yol</span>
              <code>{entry.resolved_file_path || "-"}</code>
              <span>Son kontrol</span>
              <strong>{dateTimeLabel(entry.last_checked_at)}</strong>
            </div>
            {entry.file_status === "Eksik" && (
              <p className="file-library-missing-copy">Bu PDF kaynak klasöründe bulunamadı.</p>
            )}
          </article>
        ))}
        {visibleEntries.length === 0 && <div className="empty-state compact">Bu filtre için dosya yok.</div>}
      </div>
    </section>
  );
}
