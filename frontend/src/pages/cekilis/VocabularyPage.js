import React, { useState, useEffect, useRef } from 'react';
import { BookOpen, Plus, Search, Lightbulb, Trophy, BarChart3, Download, Upload, FileSpreadsheet } from 'lucide-react';
import vocabularyService from '@/services/vocabularyService';
import WordList from '@/components/vocabulary/WordList';
import AddWordForm from '@/components/vocabulary/AddWordForm';
import WordSearch from '@/components/vocabulary/WordSearch';
import QuizMode from '@/components/vocabulary/QuizMode';
import PracticeMode from '@/components/vocabulary/PracticeMode';
import VocabularyStats from '@/components/vocabulary/VocabularyStats';
import Layout from '@/components/Layout';
import { toast } from 'sonner';

const VocabularyPage = () => {
    const [activeTab, setActiveTab] = useState('list');
    const [words, setWords] = useState([]);
    const [statistics, setStatistics] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [importing, setImporting] = useState(false);
    const [importResult, setImportResult] = useState(null);
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (activeTab === 'list') {
            loadWords();
        } else if (activeTab === 'stats') {
            loadStatistics();
        }
    }, [activeTab]);

    const loadWords = async () => {
        setIsLoading(true);
        try {
            const data = await vocabularyService.getWords();
            setWords(data);
        } catch (error) {
            console.error('Error loading words:', error);
            toast.error('Kelimeler yüklenirken bir hata oluştu');
        } finally {
            setIsLoading(false);
        }
    };

    const loadStatistics = async () => {
        setIsLoading(true);
        try {
            const data = await vocabularyService.getStatistics();
            setStatistics(data);
        } catch (error) {
            console.error('Error loading statistics:', error);
            toast.error('İstatistikler yüklenirken bir hata oluştu');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddWord = async (wordData) => {
        try {
            await vocabularyService.addWord(wordData);
            toast.success('Kelime başarıyla eklendi!');
            if (activeTab === 'list') {
                loadWords();
            }
            setActiveTab('list');
        } catch (error) {
            const errorMessage = error.response?.data?.detail || 'Kelime eklenirken bir hata oluştu';
            toast.error(errorMessage);
            throw error;
        }
    };

    const handleDeleteWord = async (wordId) => {
        if (!window.confirm('Bu kelimeyi silmek istediğinizden emin misiniz?')) {
            return;
        }

        try {
            await vocabularyService.deleteWord(wordId);
            toast.success('Kelime başarıyla silindi!');
            loadWords();
        } catch (error) {
            toast.error('Kelime silinirken bir hata oluştu');
        }
    };

    const handleEditWord = async (wordId, updateData) => {
        try {
            await vocabularyService.updateWord(wordId, updateData);
            toast.success('Kelime başarıyla güncellendi!');
            loadWords();
        } catch (error) {
            toast.error('Kelime güncellenirken bir hata oluştu');
        }
    };

    const handleSearchWord = async (query) => {
        return await vocabularyService.searchWord(query);
    };

    const handleGenerateQuiz = async () => {
        return await vocabularyService.generateQuiz();
    };

    const handleSubmitQuiz = async (answers) => {
        return await vocabularyService.submitQuiz(answers);
    };

    const handlePracticeSentence = async (sentence) => {
        return await vocabularyService.practiceSentence(sentence);
    };

    const triggerBlobDownload = (response, fallbackName) => {
        const cd = response.headers?.['content-disposition'] || '';
        const match = cd.match(/filename="?([^";]+)"?/i);
        const filename = match ? match[1] : fallbackName;
        const url = window.URL.createObjectURL(new Blob([response.data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    };

    const handleDownloadTemplate = async () => {
        try {
            const res = await vocabularyService.downloadTemplate();
            triggerBlobDownload(res, 'kelime_havuzu_sablonu.xlsx');
            toast.success('Şablon indirildi');
        } catch (error) {
            console.error(error);
            toast.error('Şablon indirilemedi');
        }
    };

    const handleExportExcel = async () => {
        try {
            const res = await vocabularyService.exportExcel();
            triggerBlobDownload(res, 'kelime_havuzu.xlsx');
            toast.success('Excel dosyası indirildi');
        } catch (error) {
            console.error(error);
            toast.error('Excel dışa aktarımı başarısız');
        }
    };

    const handleImportFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setImporting(true);
        setImportResult(null);
        try {
            const result = await vocabularyService.importExcel(file);
            setImportResult(result);
            if (result.added > 0) {
                toast.success(`${result.added} yeni kelime eklendi`);
            } else if (result.error_count > 0) {
                toast.error(`İçe aktarma tamamlandı (hatalar var). ${result.message}`);
            } else {
                toast.info(result.message || 'Yeni kelime eklenmedi');
            }
            if (activeTab === 'list') {
                loadWords();
            }
        } catch (error) {
            const msg = error.response?.data?.detail || 'Excel içe aktarımı başarısız';
            toast.error(typeof msg === 'string' ? msg : 'Excel içe aktarımı başarısız');
        } finally {
            setImporting(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const tabs = [
        { id: 'list', name: 'Kelime Listesi', icon: BookOpen },
        { id: 'add', name: 'Kelime Ekle', icon: Plus },
        { id: 'search', name: 'Kelime Ara', icon: Search },
        { id: 'practice', name: 'Cümle Pratiği', icon: Lightbulb },
        { id: 'quiz', name: 'Quiz', icon: Trophy },
        { id: 'stats', name: 'İstatistikler', icon: BarChart3 },
    ];

    return (
        <Layout>
            <div className="space-y-6">
                <div className="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-2 flex items-center gap-3">
                            <BookOpen className="h-8 w-8 text-blue-600" />
                            İngilizce Kelime Havuzu
                        </h1>
                        <p className="text-gray-600">
                            Kelimelerinizi ekleyin, pratik yapın ve kendinizi test edin!
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button
                            data-testid="vocab-download-template-btn"
                            onClick={handleDownloadTemplate}
                            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
                        >
                            <FileSpreadsheet className="h-4 w-4" />
                            Şablon İndir
                        </button>
                        <button
                            data-testid="vocab-import-excel-btn"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={importing}
                            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors disabled:opacity-50"
                        >
                            <Upload className="h-4 w-4" />
                            {importing ? 'Yükleniyor...' : "Excel'den İçe Aktar"}
                        </button>
                        <button
                            data-testid="vocab-export-excel-btn"
                            onClick={handleExportExcel}
                            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                        >
                            <Download className="h-4 w-4" />
                            Excel&apos;e Aktar
                        </button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".xlsx,.xls"
                            onChange={handleImportFileChange}
                            className="hidden"
                            data-testid="vocab-import-file-input"
                        />
                    </div>
                </div>

                {importResult && (
                    <div
                        data-testid="vocab-import-result"
                        className="bg-white rounded-lg shadow-sm border border-gray-200 p-4"
                    >
                        <div className="flex items-center justify-between mb-2">
                            <h3 className="font-semibold text-gray-800">İçe Aktarma Sonucu</h3>
                            <button
                                onClick={() => setImportResult(null)}
                                className="text-sm text-gray-500 hover:text-gray-700"
                            >
                                Kapat
                            </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2 mb-3">
                            <div className="bg-emerald-50 border border-emerald-100 rounded p-3 text-center">
                                <div className="text-2xl font-bold text-emerald-700">{importResult.added}</div>
                                <div className="text-xs text-emerald-700">Eklendi</div>
                            </div>
                            <div className="bg-amber-50 border border-amber-100 rounded p-3 text-center">
                                <div className="text-2xl font-bold text-amber-700">{importResult.skipped_existing}</div>
                                <div className="text-xs text-amber-700">Atlandı (mevcut)</div>
                            </div>
                            <div className="bg-rose-50 border border-rose-100 rounded p-3 text-center">
                                <div className="text-2xl font-bold text-rose-700">{importResult.error_count}</div>
                                <div className="text-xs text-rose-700">Hatalı satır</div>
                            </div>
                        </div>
                        {importResult.errors && importResult.errors.length > 0 && (
                            <div className="max-h-40 overflow-y-auto border border-gray-200 rounded p-2 bg-gray-50">
                                <ul className="text-xs text-gray-700 space-y-1">
                                    {importResult.errors.map((err, i) => (
                                        <li key={i}>
                                            <span className="font-semibold">Satır {err.row}:</span> {err.error}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}

                {/* Tabs */}
                <div className="bg-white rounded-lg shadow-md">
                    <div className="flex flex-wrap border-b border-gray-200">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 font-medium transition-all ${activeTab === tab.id
                                            ? 'border-b-2 border-blue-600 text-blue-600 bg-blue-50'
                                            : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                                        }`}
                                >
                                    <Icon className="h-5 w-5" />
                                    <span className="hidden sm:inline">{tab.name}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Tab Content */}
                <div>
                    {isLoading && activeTab === 'list' ? (
                        <div className="bg-white rounded-lg shadow-md p-12 text-center">
                            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                            <p className="text-gray-600">Kelimeler yükleniyor...</p>
                        </div>
                    ) : (
                        <>
                            {activeTab === 'list' && (
                                <WordList
                                    words={words}
                                    onDelete={handleDeleteWord}
                                    onEdit={handleEditWord}
                                />
                            )}
                            {activeTab === 'add' && <AddWordForm onAdd={handleAddWord} />}
                            {activeTab === 'search' && <WordSearch onSearch={handleSearchWord} />}
                            {activeTab === 'practice' && (
                                <PracticeMode onPracticeSentence={handlePracticeSentence} />
                            )}
                            {activeTab === 'quiz' && (
                                <QuizMode
                                    onGenerateQuiz={handleGenerateQuiz}
                                    onSubmitQuiz={handleSubmitQuiz}
                                />
                            )}
                            {activeTab === 'stats' && <VocabularyStats statistics={statistics} />}
                        </>
                    )}
                </div>
            </div>
        </Layout>
    );
};

export default VocabularyPage;
