/**
 * PanelAkordeon — mobil Ana Sayfa paneli: varsayılan kapalı, başlıkta tek satırlık özet.
 * Panel bileşeni kapalıyken de bağlı kalır (veriyi çekip `onOzet` ile özet/veri durumunu bildirir);
 * verisi olmayan panel hiç gösterilmez.
 */
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export default function PanelAkordeon({ baslik, panelKey, render }) {
  const [acik, setAcik] = useState(false);
  const [durum, setDurum] = useState({ yuklendi: false, veriVar: false, ozet: '' });
  const onOzet = React.useCallback((v) => {
    setDurum((d) => (d.yuklendi && d.veriVar === !!v.veriVar && d.ozet === v.ozet ? d : { yuklendi: true, veriVar: !!v.veriVar, ozet: v.ozet || '' }));
  }, []);

  const gorunur = durum.yuklendi && durum.veriVar;
  const icerikId = `panel-icerik-${panelKey}`;

  return (
    <div className={gorunur ? 'rounded-xl border bg-white shadow-sm' : 'hidden'} data-testid={`mobil-panel-${panelKey}`}>
      {gorunur && (
        <button
          type="button"
          onClick={() => setAcik((a) => !a)}
          aria-expanded={acik}
          aria-controls={icerikId}
          className="w-full min-h-[56px] flex items-center gap-3 px-3 py-2 text-left"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-kart-baslik font-semibold text-gray-900 truncate">{baslik}</span>
            <span className="block text-etiket text-gray-600 truncate">{durum.ozet}</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${acik ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
      <div id={icerikId} className={gorunur && acik ? 'border-t p-2' : 'hidden'}>
        {render(onOzet)}
      </div>
    </div>
  );
}
