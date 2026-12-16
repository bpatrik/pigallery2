import { Injectable, inject } from '@angular/core';
import {NetworkService} from '../../../model/network/network.service';
import {ExtensionListItem} from '../../../../../common/entities/extension/ExtensionListItem';
import {ExtensionInstallResultDTO} from '../../../../../common/entities/extension/ExtensionInstallResultDTO';

@Injectable({
  providedIn: 'root'
})
export class ExtensionInstallerService {
  private networkService = inject(NetworkService);


  public getExtensions(): Promise<ExtensionListItem[]> {
    return this.networkService.getJson('/admin/extensions/list');
  }

  public installExtension(extensionId: string): Promise<ExtensionInstallResultDTO> {
    return this.networkService.postJson('/admin/extensions/install', {id: extensionId});
  }

  public reloadExtension(extensionPath: string): Promise<void> {
    return this.networkService.postJson('/admin/extensions/reload', {path: extensionPath});
  }

  public deleteExtension(extensionPath: string): Promise<void> {
    return this.networkService.postJson('/admin/extensions/delete', {path: extensionPath});
  }
}
