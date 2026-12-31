import { Info, RecentType } from '@/types';
import { Component, Element, h, Prop } from '@stencil/core';
import { translate } from '@/i18n';

@Component({
  tag: 'nl-login-status',
  // styleUrl: 'nl-login-status.css',
  shadow: false,
})
export class NlLoginStatus {
  @Element() element: HTMLElement;
  @Prop() info: RecentType | Info | undefined;

  render() {
    let key: 'auth.statusExtension' | 'auth.statusReadOnly' | 'auth.statusConnect' | 'auth.statusTemporary' | 'auth.statusDelegated' | '' = '';
    let color = '';
    if (this.info.authMethod === 'extension') {
      key = 'auth.statusExtension';
      color = 'border-yellow-300 text-yellow-500 bg-yellow-100';
    } else if (this.info.authMethod === 'readOnly') {
      key = 'auth.statusReadOnly';
      color = 'border-gray-300 text-gray-400 bg-gray-100';
    } else if (this.info.authMethod === 'connect') {
      key = 'auth.statusConnect';
      color = 'border-teal-300 text-teal-600 bg-teal-100';
    } else if (this.info.authMethod === 'local') {
      key = 'auth.statusTemporary';
      color = 'border-red-300 text-red-600 bg-red-100';
    } else if (this.info.authMethod === 'otp') {
      key = 'auth.statusDelegated';
      color = 'border-orange-300 text-orange-600 bg-orange-100';
    } else {
      console.log('unknown auth method', this.info);
      throw new Error('Unknown auth method');
    }

    return (
      <div>
        <span class={`${color} rounded-xl border w-auto text-[10px] px-1 `}>{translate(this.element, key)}</span>
      </div>
    );
  }
}
