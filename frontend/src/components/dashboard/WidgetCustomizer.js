/**
 * WidgetCustomizer - Hangi widget'ların gösterileceğini seçme dialog'u
 */
import React from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';

export default function WidgetCustomizer({ widgets, visible, onChange }) {
  const [open, setOpen] = React.useState(false);
  const [local, setLocal] = React.useState(visible);

  React.useEffect(() => setLocal(visible), [visible]);

  const toggle = (key) => setLocal({ ...local, [key]: !local[key] });

  const save = () => {
    onChange(local);
    setOpen(false);
  };

  const reset = () => {
    const all = {};
    widgets.forEach((w) => { all[w.key] = true; });
    setLocal(all);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <SettingsIcon className="h-4 w-4" /> Düzenle
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dashboard Widget'ları</DialogTitle>
          <DialogDescription>Görüntülemek istediğiniz panelleri seçin.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {widgets.map((w) => (
            <div key={w.key} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded ${w.color || 'bg-blue-500'} flex items-center justify-center text-white text-xs font-bold`}>
                  {w.label.charAt(0)}
                </div>
                <Label className="font-medium cursor-pointer" htmlFor={`w-${w.key}`}>{w.label}</Label>
              </div>
              <Switch id={`w-${w.key}`} checked={local[w.key] !== false} onCheckedChange={() => toggle(w.key)} />
            </div>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={reset}>Tümünü Göster</Button>
          <Button onClick={save} className="bg-blue-600 hover:bg-blue-700">Kaydet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
