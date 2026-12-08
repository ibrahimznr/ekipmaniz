import React, { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Italic, Underline, Strikethrough, Heading2, Heading3, List, ListOrdered, Quote, Minus, Undo2, Redo2, Link2 } from 'lucide-react';

const Dugme = ({ aktif, onClick, title, children, disabled }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={!!aktif}
    disabled={disabled}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-200 disabled:opacity-40 ${aktif ? 'bg-slate-200 text-blue-700' : ''}`}
  >
    {children}
  </button>
);

export default function YasalEditor({ value, onChange, editable = true }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] } })],
    content: value || '',
    editable,
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor: ed }) => onChange?.(ed.getHTML()),
  });

  // Dışarıdan içerik değişirse (ör. DOCX yüklemesi) editörü güncelle
  useEffect(() => {
    if (editor && value !== undefined && value !== editor.getHTML()) {
      editor.commands.setContent(value || '', { emitUpdate: false });
    }
  }, [value, editor]);

  useEffect(() => { editor?.setEditable(editable); }, [editable, editor]);

  if (!editor) return null;
  const c = () => editor.chain().focus();
  const linkEkle = () => {
    const onceki = editor.getAttributes('link').href || '';
    const url = window.prompt('Bağlantı adresi (boş bırakılırsa kaldırılır)', onceki);
    if (url === null) return;
    if (!url) { c().unsetLink().run(); return; }
    c().extendMarkRange('link').setLink({ href: url }).run();
  };

  return (
    <div className="rounded-lg border border-slate-300 bg-white" data-testid="yasal-editor">
      {editable && (
        <div className="flex flex-wrap gap-0.5 border-b border-slate-200 bg-slate-50 p-1 sticky top-0 z-10 rounded-t-lg">
          <Dugme title="Kalın" aktif={editor.isActive('bold')} onClick={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></Dugme>
          <Dugme title="İtalik" aktif={editor.isActive('italic')} onClick={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></Dugme>
          <Dugme title="Altı çizili" aktif={editor.isActive('underline')} onClick={() => c().toggleUnderline().run()}><Underline className="h-4 w-4" /></Dugme>
          <Dugme title="Üstü çizili" aktif={editor.isActive('strike')} onClick={() => c().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></Dugme>
          <span className="mx-1 w-px bg-slate-200" />
          <Dugme title="Başlık" aktif={editor.isActive('heading', { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /></Dugme>
          <Dugme title="Alt başlık" aktif={editor.isActive('heading', { level: 3 })} onClick={() => c().toggleHeading({ level: 3 }).run()}><Heading3 className="h-4 w-4" /></Dugme>
          <Dugme title="Madde işaretli liste" aktif={editor.isActive('bulletList')} onClick={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></Dugme>
          <Dugme title="Numaralı liste" aktif={editor.isActive('orderedList')} onClick={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Dugme>
          <Dugme title="Alıntı" aktif={editor.isActive('blockquote')} onClick={() => c().toggleBlockquote().run()}><Quote className="h-4 w-4" /></Dugme>
          <Dugme title="Ayraç çizgisi" onClick={() => c().setHorizontalRule().run()}><Minus className="h-4 w-4" /></Dugme>
          <Dugme title="Bağlantı" aktif={editor.isActive('link')} onClick={linkEkle}><Link2 className="h-4 w-4" /></Dugme>
          <span className="mx-1 w-px bg-slate-200" />
          <Dugme title="Geri al" disabled={!editor.can().undo()} onClick={() => c().undo().run()}><Undo2 className="h-4 w-4" /></Dugme>
          <Dugme title="Yinele" disabled={!editor.can().redo()} onClick={() => c().redo().run()}><Redo2 className="h-4 w-4" /></Dugme>
        </div>
      )}
      <EditorContent editor={editor} className="yasal-icerik yasal-editor px-3 py-2 min-h-[280px] sm:min-h-[360px] text-slate-800" />
    </div>
  );
}
