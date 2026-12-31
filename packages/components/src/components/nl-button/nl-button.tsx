import { Component, h, Prop } from '@stencil/core';
import { LocaleMessageOverrides, LocaleSelection, NlTheme } from '@/types';
import { IButton } from '@/types/button';

@Component({
  tag: 'nl-button',
  shadow: true,
})
export class NlButton implements IButton {
  @Prop() theme: NlTheme = 'default';
  @Prop() darkMode: boolean = false;
  @Prop() titleBtn?: string;
  @Prop() disabled = false;
  @Prop() locale?: LocaleSelection;
  @Prop() messages?: LocaleMessageOverrides;

  render() {
    return <button-base theme={this.theme} darkMode={this.darkMode} titleBtn={this.titleBtn} disabled={this.disabled} />;
  }
}
