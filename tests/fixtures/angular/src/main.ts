import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

@Component({ selector: 'app-root', template: '<h1 id="ok">Angular {{ n() }}</h1>' })
class AppRoot { readonly n = signal(1); }

bootstrapApplication(AppRoot, { providers: [provideZonelessChangeDetection()] });
