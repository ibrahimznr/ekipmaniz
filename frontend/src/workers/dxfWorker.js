/* DXF ayrıştırma worker'ı — dxf-viewer kütüphanesi talimatı gereği bu tek satır
 * çağrıyı üst düzeyde yapar ve başka bir şey yapmaz. UI iş parçacığının
 * donmasını önler.
 */
import { DxfViewer } from 'dxf-viewer';
DxfViewer.SetupWorker();
