import { Component, Element, Event, EventEmitter, Prop, h } from '@stencil/core';
import { state } from '@/store';
import { CURRENT_MODULE, MessageKey } from '@/types';
import { translate } from '@/i18n';

@Component({
  tag: 'nl-loading',
  styleUrl: 'nl-loading.css',
  shadow: false,
})
export class NlLoading {
  @Element() element: HTMLElement;
  @Event() nlStopFetch: EventEmitter<boolean>;
  @Event() nlContinue: EventEmitter<boolean>;
  @Prop() path: string;

  handleStop(e) {
    e.preventDefault();
    this.nlStopFetch.emit();
  }

  handleContinueClick(e) {
    e.preventDefault();
    // reset();
    this.nlContinue.emit();
  }

  render() {
    let title: MessageKey | '' = 'auth.loadingConnectionTitle';
    let text: MessageKey | '' = 'auth.loadingConnectionDescription';
    if (state.njumpIframe) {
      title = '';
      text = '';
    } else if (this.path === CURRENT_MODULE.LOCAL_SIGNUP) {
      title = 'auth.creatingTitle';
      text = 'auth.creatingDescription';
    } else if (state.authUrl) {
      if (state.isLoading) {
        title = 'auth.confirmingTitle';
        text = 'auth.confirmingDescription';
      } else {
        title = 'auth.almostReadyTitle';
        text = 'auth.almostReadyDescription';
      }
    }

    const showButton = this.path !== CURRENT_MODULE.LOCAL_SIGNUP;
    const showIframe = !state.isLoading && state.iframeUrl && state.authUrl;
    const iframeUrl = state.iframeUrl ? `${state.iframeUrl}?connect=${encodeURIComponent(state.authUrl)}` : '';

    return (
      <div class="p-4 overflow-y-auto">
        {title && <h1 class="nl-title font-bold text-center text-4xl">{translate(this.element, title)}</h1>}
        {text && <p class="nl-description font-light text-center text-lg pt-2 max-w-96 mx-auto">{translate(this.element, text)}</p>}
        {!state.njumpIframe && !state.authUrl && state.isLoading && (
          <div class="mt-10 mb-10 ml-auto mr-auto w-20">
            <span
              slot="icon-start"
              class="animate-spin-loading ml-auto mr-auto inline-block w-20 h-20 border-[4px] border-current border-t-transparent text-slate-900 dark:text-gray-300 rounded-full"
              role="status"
              aria-label={translate(this.element, 'common.loading')}
            ></span>
          </div>
        )}
        <div class="ps-4 pe-4 overflow-y-auto">
          <p class="nl-error font-light text-center text-sm max-w-96 mx-auto">{state.errorKey ? translate(this.element, state.errorKey) : state.error}</p>
        </div>
        {iframeUrl && (
          <div class="mt-3 ml-auto mr-auto w-72 flex justify-center">
            <iframe src={iframeUrl} width="180px" height="80px" style={{ display: showIframe ? 'block' : 'none', border: '0' }}></iframe>
          </div>
        )}
        {state.njumpIframe && (
          <div class="mt-3 ml-auto mr-auto flex justify-center">
            <iframe srcdoc={state.njumpIframe} width="600px" style={{ border: '0', height: '80vh', borderRadius: '8px' }}></iframe>
          </div>
        )}
        {showButton && (
          <div class="mt-3 ml-auto mr-auto w-72">
            {state.isLoading && !state.authUrl && <p class="nl-description font-light text-center text-xs mb-2 opacity-60">{translate(this.element, 'auth.pressCancelToAbort')}</p>}
            <button-base
              onClick={e => {
                if (state.authUrl && !state.isLoading) {
                  this.handleContinueClick(e);
                } else {
                  this.handleStop(e);
                }
              }}
              titleBtn={translate(this.element, !state.isLoading ? 'common.continue' : 'common.cancel')}
            />
          </div>
        )}
      </div>
    );
  }
}
