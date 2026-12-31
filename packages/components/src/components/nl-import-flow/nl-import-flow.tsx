import { Component, Element, h, Fragment, State, Prop, Event, EventEmitter } from '@stencil/core';
import { state } from '@/store';
import { ConnectionString, MessageKey } from '@/types';
import { translate } from '@/i18n';

@Component({
  tag: 'nl-import-flow',
  styleUrl: 'nl-import-flow.css',
  shadow: false,
})
export class NlImportFlow {
  @Element() element: HTMLElement;
  @Prop({ mutable: true }) titleInfo?: string;
  @Prop() titleImport?: string;
  @Prop() services: ConnectionString[] = [];
  @Prop() keyExportStatus: 'idle' | 'copying' | 'copied' | 'error' = 'idle';
  @Prop() keyExportError = '';
  @Prop() keyExportErrorKey?: MessageKey;

  @State() isContinued = false;
  @State() isKeyBackup = false;

  @Event() nlImportAccount: EventEmitter<ConnectionString>;
  @Event() nlExportKeys: EventEmitter<void>;

  handleDomainSelect(event: CustomEvent<string>) {
    const s = this.services.find(s => s.domain === event.detail);
    state.nlImport = s;
  }

  handleCreateAccount(e: MouseEvent) {
    e.preventDefault();
    this.nlImportAccount.emit(state.nlImport);
  }

  handleContinue() {
    this.isContinued = true;
  }

  handleContinueKeyBackup() {
    this.isKeyBackup = true;
  }

  copyToClipboard() {
    this.nlExportKeys.emit();
  }

  render() {
    if (!this.isContinued && !this.isKeyBackup) {
      return (
        <div class="p-4 overflow-y-auto">
          <h1 class="nl-title font-bold text-center text-2xl">{this.titleInfo ?? translate(this.element, 'auth.backupKeysTitle')}</h1>
          <p class="nl-description whitespace-pre-line font-light text-sm pt-2 pb-2 max-w-96 mx-auto">{translate(this.element, 'auth.backupKeysDescription')}</p>
          <div class="ml-auto mr-auto mb-2 w-72">
            <button-base onClick={() => this.handleContinue()} titleBtn={translate(this.element, 'auth.importToKeyStore')} />
          </div>
          <div class="ml-auto mr-auto w-72">
            <button-base onClick={() => this.handleContinueKeyBackup()} titleBtn={translate(this.element, 'auth.exportKeys')} />
          </div>
        </div>
      );
    }

    if (this.isKeyBackup) {
      return (
        <div class="p-4 overflow-y-auto">
          <h1 class="nl-title font-bold text-center text-2xl">{translate(this.element, 'auth.keyExport')}</h1>
          <p class="nl-description whitespace-pre-line font-light text-sm pt-2 pb-2 max-w-96 mx-auto">{translate(this.element, 'auth.secretKeyBackupDescription')}</p>
          <div class="max-w-72 mx-auto">
            <div class="ml-auto mr-auto mb-2 w-72">
              <button-base
                onClick={() => this.copyToClipboard()}
                disabled={this.keyExportStatus === 'copying'}
                titleBtn={translate(this.element, this.keyExportStatus === 'copied' ? 'auth.copied' : this.keyExportStatus === 'copying' ? 'auth.copying' : 'auth.copySecretKey')}
              />
            </div>
            {this.keyExportStatus === 'copied' && (
              <p class="nl-description text-sm mb-2" role="status">
                {translate(this.element, 'auth.keyCopiedStatus')}
              </p>
            )}
            {this.keyExportStatus === 'error' && (
              <p class="nl-error text-sm mb-2" role="alert">
                {this.keyExportErrorKey ? translate(this.element, this.keyExportErrorKey) : this.keyExportError}
              </p>
            )}
            <button-base onClick={() => (this.isKeyBackup = false)} titleBtn={translate(this.element, 'common.back')} />
          </div>
        </div>
      );
    }

    const options = this.services.filter(s => s.canImport).map(s => ({ name: s.domain!, value: s.domain! }));

    return (
      <Fragment>
        <div class="p-4 overflow-y-auto">
          <h1 class="nl-title font-bold text-center text-2xl">{this.titleImport ?? translate(this.element, 'auth.importKeysTitle')}</h1>
          <p class="nl-description font-light text-center text-sm pt-2 max-w-96 mx-auto">{translate(this.element, 'auth.importKeysDescription')}</p>
        </div>

        <div class="max-w-72 mx-auto mb-5">
          <div class="mb-0.5">
            <nl-select onSelectDomain={e => this.handleDomainSelect(e)} selected={0} options={options}></nl-select>
          </div>
          <p class="nl-title font-light text-sm mb-2">{translate(this.element, 'auth.defaultProviderHint')}</p>

          <div class="ps-4 pe-4 overflow-y-auto">
            <p class="nl-error font-light text-center text-sm max-w-96 mx-auto">{state.errorKey ? translate(this.element, state.errorKey) : state.error}</p>
          </div>

          <button-base disabled={state.isLoading} onClick={e => this.handleCreateAccount(e)} titleBtn={translate(this.element, 'auth.startImporting')}>
            {state.isLoading ? (
              <span
                slot="icon-start"
                class="animate-spin-loading inline-block w-4 h-4 border-[3px] border-current border-t-transparent text-slate-900 dark:text-gray-300 rounded-full"
                role="status"
                aria-label={translate(this.element, 'common.loading')}
              ></span>
            ) : (
              <svg slot="icon-start" style={{ display: 'none' }} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM3 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 9.374 21c-2.331 0-4.512-.645-6.374-1.766Z"
                />
              </svg>
            )}
          </button-base>
          <div class="mt-2">
            <button-base onClick={() => (this.isContinued = false)} titleBtn={translate(this.element, 'common.back')} />
          </div>
        </div>
      </Fragment>
    );
  }
}
