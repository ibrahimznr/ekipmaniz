import React, { useState, useRef } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Download, Upload, Database, HardDrive, ShieldAlert, CheckCircle2, Loader2 } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;

const BackupCenterPage = () => {
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadTotal, setDownloadTotal] = useState(0);

  const [restoreFile, setRestoreFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const fileInputRef = useRef(null);

  const humanBytes = (b) => {
    if (!b) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
    return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadProgress(0);
    setDownloadTotal(0);
    try {
      const token = localStorage.getItem('token');
      // Fetch as blob with progress tracking
      const resp = await axios.get(`${API}/api/backup/export`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
        onDownloadProgress: (evt) => {
          if (evt.total) {
            setDownloadTotal(evt.total);
            setDownloadProgress(evt.loaded);
          } else {
            setDownloadProgress(evt.loaded);
          }
        },
        // Bulut sınırları geçebilmesi için uzun timeout
        timeout: 30 * 60 * 1000,
      });

      // Filename'i Content-Disposition'dan al
      let filename = `ekipmaniz-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      const cd = resp.headers['content-disposition'] || resp.headers['Content-Disposition'];
      if (cd) {
        const m = cd.match(/filename="?([^";]+)"?/i);
        if (m) filename = m[1];
      }

      const url = window.URL.createObjectURL(new Blob([resp.data], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      toast.success('Yedek başarıyla indirildi. Fiziksel kart/harici diskinize kaydedebilirsiniz.');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || err.message || 'Yedek indirilemedi');
    } finally {
      setDownloading(false);
    }
  };

  const onFilePick = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.zip')) {
      toast.error('Lütfen .zip formatında yedek dosyası seçin');
      return;
    }
    setRestoreFile(f);
    setLastResult(null);
  };

  const handleRestore = async () => {
    if (!restoreFile) {
      toast.error('Önce bir yedek dosyası seçin');
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    setLastResult(null);
    try {
      const token = localStorage.getItem('token');
      const fd = new FormData();
      fd.append('file', restoreFile);
      const resp = await axios.post(`${API}/api/backup/import`, fd, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        },
        timeout: 30 * 60 * 1000,
      });
      setLastResult(resp.data);
      toast.success(`Geri yükleme tamamlandı: ${resp.data.collections_restored?.length || 0} koleksiyon, ${resp.data.docs_inserted} doküman, ${resp.data.media_uploaded} medya.`);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || err.message || 'Geri yükleme başarısız');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-5xl mx-auto p-4 space-y-6" data-testid="backup-center-page">
        <div className="flex items-center gap-3">
          <HardDrive className="h-7 w-7 text-blue-700" />
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Yedekleme Merkezi</h1>
            <p className="text-sm text-gray-600">
              Tüm veritabanını ve yüklenmiş dosyaları fiziksel bir karta / harici diske yedekleyin veya yedekten geri yükleyin.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* EXPORT */}
          <Card className="border-blue-200">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-blue-900">
                <Download className="h-5 w-5" />
                Sistem Yedeğini İndir
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="text-sm text-gray-700 space-y-2">
                <p>Aşağıdaki tuşa basınca sistem:</p>
                <ul className="list-disc list-inside text-gray-600 space-y-1">
                  <li>Tüm MongoDB koleksiyonlarını (projeler, ekipmanlar, raporlar, metrajlar vb.) JSON olarak arşivler.</li>
                  <li>Yüklenmiş medya/CAD dosyalarını Object Storage&apos;dan indirir.</li>
                  <li>Hepsini tek bir <code>.zip</code> içine paketleyip bilgisayarınıza indirir.</li>
                </ul>
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mt-2">
                  <ShieldAlert className="inline h-3 w-3 mr-1" />
                  Sadece admin rolündeki kullanıcılar bu işlemi yapabilir. Yedek dosyasını hassas veri gibi güvenli saklayın.
                </p>
              </div>

              <Button
                onClick={handleDownload}
                disabled={downloading}
                className="w-full bg-blue-600 hover:bg-blue-700"
                data-testid="download-backup-btn"
              >
                {downloading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Yedekleniyor, lütfen bekleyin...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 mr-2" />
                    Yedeği İndir (.zip)
                  </>
                )}
              </Button>

              {downloading && (
                <div className="space-y-1">
                  {downloadTotal > 0 ? (
                    <>
                      <Progress value={(downloadProgress / downloadTotal) * 100} />
                      <p className="text-xs text-gray-600 text-center">
                        {humanBytes(downloadProgress)} / {humanBytes(downloadTotal)}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-gray-600 text-center animate-pulse">
                      {humanBytes(downloadProgress)} indiriliyor...
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* IMPORT */}
          <Card className="border-red-200">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-red-900">
                <Upload className="h-5 w-5" />
                Yedekten Geri Yükle
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="text-sm text-gray-700 space-y-2">
                <p>Fiziksel karttan / harici diskten daha önce aldığınız yedek dosyasını (<code>.zip</code>) seçin ve geri yükleyin.</p>
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                  <ShieldAlert className="inline h-3 w-3 mr-1" />
                  <strong>DİKKAT:</strong> Geri yükleme mevcut veritabanı içeriğini <strong>siler ve değiştirir</strong>. Bu işlem geri alınamaz.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={onFilePick}
                className="hidden"
                data-testid="restore-file-input"
              />
              <div className="flex gap-2">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  variant="outline"
                  className="flex-1 border-red-300 text-red-700 hover:bg-red-50"
                  data-testid="pick-restore-file-btn"
                >
                  <Database className="h-4 w-4 mr-2" />
                  Yedek Dosyası Seç
                </Button>
                <Button
                  onClick={() => setConfirmOpen(true)}
                  disabled={!restoreFile || uploading}
                  className="flex-1 bg-red-600 hover:bg-red-700"
                  data-testid="restore-btn"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Yükleniyor... %{uploadProgress}
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 mr-2" />
                      Geri Yükle
                    </>
                  )}
                </Button>
              </div>

              {restoreFile && (
                <div className="text-xs bg-gray-50 border border-gray-200 rounded p-2 flex justify-between">
                  <span className="truncate max-w-[75%]">{restoreFile.name}</span>
                  <span className="text-gray-500">{humanBytes(restoreFile.size)}</span>
                </div>
              )}

              {uploading && uploadProgress > 0 && (
                <Progress value={uploadProgress} />
              )}

              {lastResult && (
                <div className="text-xs bg-green-50 border border-green-200 rounded p-3 space-y-1" data-testid="restore-result">
                  <div className="flex items-center gap-2 text-green-800 font-medium">
                    <CheckCircle2 className="h-4 w-4" />
                    Geri yükleme başarılı
                  </div>
                  <div className="text-green-700">
                    Koleksiyon: <strong>{lastResult.collections_restored?.length || 0}</strong> · Doküman: <strong>{lastResult.docs_inserted}</strong> · Medya: <strong>{lastResult.media_uploaded}</strong>
                    {lastResult.media_failed > 0 && ` (${lastResult.media_failed} medya hatalı)`}
                  </div>
                  {lastResult.errors?.length > 0 && (
                    <details className="text-red-700 mt-1">
                      <summary className="cursor-pointer">Hatalar ({lastResult.errors.length})</summary>
                      <ul className="mt-1 space-y-0.5 max-h-32 overflow-auto">
                        {lastResult.errors.slice(0, 20).map((e, i) => (<li key={i}>· {e}</li>))}
                      </ul>
                    </details>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-red-700">
                <ShieldAlert className="h-5 w-5" />
                Geri yüklemeyi onaylıyor musunuz?
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-2">
                <span className="block">
                  Bu işlem, seçtiğiniz yedek içindeki koleksiyonlar için <strong>mevcut veritabanı verilerini silecek</strong> ve arşivdeki içerikle değiştirecektir.
                </span>
                <span className="block">
                  Medya dosyaları da Emergent Object Storage&apos;a tekrar yüklenecektir. İşlem geri alınamaz.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel data-testid="restore-cancel-btn">Vazgeç</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => { setConfirmOpen(false); handleRestore(); }}
                className="bg-red-600 hover:bg-red-700"
                data-testid="restore-confirm-btn"
              >
                Evet, Geri Yükle
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Layout>
  );
};

export default BackupCenterPage;
