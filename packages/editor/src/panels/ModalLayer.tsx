// ModalLayer.tsx — renders the active modal based on modal-store (lazy-loaded per F-6ebabb6c)

import { lazy, Suspense } from 'react';
import { useModalStore } from '../store/modal-store.js';
import { useEditorStore } from '../store/editor-store.js';

const ExportModal = lazy(() => import('../panels/ExportModal.js').then((m) => ({ default: m.ExportModal })));
const ImportModal = lazy(() => import('../panels/ImportModal.js').then((m) => ({ default: m.ImportModal })));
const TemplateManager = lazy(() => import('../panels/TemplateManager.js').then((m) => ({ default: m.TemplateManager })));
const SaveTemplateModal = lazy(() => import('../panels/SaveTemplateModal.js').then((m) => ({ default: m.SaveTemplateModal })));
const SaveKitModal = lazy(() => import('../panels/SaveKitModal.js').then((m) => ({ default: m.SaveKitModal })));
const SearchOverlay = lazy(() => import('../panels/SearchOverlay.js').then((m) => ({ default: m.SearchOverlay })));
const OptionsModal = lazy(() => import('../panels/OptionsModal.js').then((m) => ({ default: m.OptionsModal })));

export function ModalLayer() {
  const { activeModal, closeModal } = useModalStore();
  const showSearch = useEditorStore((s) => s.showSearch);

  return (
    <Suspense fallback={null}>
      {activeModal === 'export' && <ExportModal onClose={closeModal} />}
      {activeModal === 'template-manager' && <TemplateManager onClose={closeModal} />}
      {activeModal === 'import' && <ImportModal onClose={closeModal} />}
      {activeModal === 'save-template' && <SaveTemplateModal onClose={closeModal} />}
      {activeModal === 'save-kit' && <SaveKitModal onClose={closeModal} />}
      {activeModal === 'options' && <OptionsModal onClose={closeModal} />}
      {showSearch && <SearchOverlay />}
    </Suspense>
  );
}
