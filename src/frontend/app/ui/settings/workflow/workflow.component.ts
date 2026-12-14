import { Component, forwardRef, OnDestroy, OnInit, inject, viewChildren, computed, signal } from '@angular/core';
import {ModalDirective} from 'ngx-bootstrap/modal';
import {
  AfterJobTrigger,
  JobScheduleDTO,
  JobScheduleDTOUtils,
  JobTriggerType,
  ScheduledJobTrigger
} from '../../../../../common/entities/job/JobScheduleDTO';
import {ScheduledJobsService} from '../scheduled-jobs.service';
import {BackendtextService} from '../../../model/backendtext.service';
import {ConfigStyle, SettingsService} from '../settings.service';
import {JobProgressDTO, JobProgressStates} from '../../../../../common/entities/job/JobProgressDTO';
import {
  AfterJobTriggerConfig,
  JobScheduleConfig,
  NeverJobTriggerConfig,
  PeriodicJobTriggerConfig,
  ScheduledJobTriggerConfig
} from '../../../../../common/config/private/PrivateConfig';
import { ControlValueAccessor, NG_VALIDATORS, NG_VALUE_ACCESSOR, type ValidationErrors, Validator, FormsModule } from '@angular/forms';
import {SortByTypes, SortingMethod} from '../../../../../common/entities/SortingMethods';
import {MediaPickDTO} from '../../../../../common/entities/MediaPickDTO';
import {SearchQueryTypes, TextSearch} from '../../../../../common/entities/SearchQueryDTO';
import {DynamicConfig} from '../../../../../common/entities/DynamicConfig';
import { DatePipe } from '@angular/common';
import { PopoverDirective } from 'ngx-bootstrap/popover';
import { NgIconComponent } from '@ng-icons/core';
import { JobButtonComponent } from './button/job-button.settings.component';
import { TimeStampDatePickerComponent } from '../../utils/timestamp-datepicker/datepicker.component';
import { TimeStampTimePickerComponent } from '../../utils/timestamp-timepicker/timepicker.component';
import { GallerySearchFieldComponent } from '../../gallery/search/search-field/search-field.gallery.component';
import { SortingMethodSettingsEntryComponent } from '../template/settings-entry/sorting-method/sorting-method.settings-entry.component';
import { JobProgressComponent } from './progress/job-progress.settings.component';

@Component({
    selector: 'app-settings-workflow',
    templateUrl: './workflow.component.html',
    styleUrl: './workflow.component.css',
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => WorkflowComponent),
            multi: true,
        },
        {
            provide: NG_VALIDATORS,
            useExisting: forwardRef(() => WorkflowComponent),
            multi: true,
        },
    ],
    imports: [
    PopoverDirective,
    NgIconComponent,
    JobButtonComponent,
    FormsModule,
    TimeStampDatePickerComponent,
    TimeStampTimePickerComponent,
    GallerySearchFieldComponent,
    SortingMethodSettingsEntryComponent,
    JobProgressComponent,
    ModalDirective,
    DatePipe
]
})
export class WorkflowComponent implements ControlValueAccessor, Validator, OnInit, OnDestroy {
  settingsService = inject(SettingsService);
  jobsService = inject(ScheduledJobsService);
  backendTextService = inject(BackendtextService);



  // set by writeValue (ngModel), not by an input, so it is a signal to refresh the view
  public readonly schedules = signal<JobScheduleConfig[]>([]);

  public readonly jobModalQL = viewChildren<ModalDirective>('jobModal');

  public disableButtons = false;
  public JobTriggerTypeMap: { key: number; value: string }[];
  public JobTriggerType = JobTriggerType;
  public periods: string[] = [];
  public showDetails: Record<string, boolean> = {};
  public JobProgressStates = JobProgressStates;
  public newSchedule: JobScheduleDTO = {
    name: '',
    config: {},
    jobName: '',
    trigger: {
      type: JobTriggerType.never,
    },
    allowParallelRun: false,
  };
  public readonly ConfigStyle = ConfigStyle;
  protected readonly SortByTypes = SortByTypes;
  // keyed by job name, a missing key means an unknown job
  readonly validJobs = computed<Record<string, boolean>>(() => {
    const valid: Record<string, boolean> = Object.create(null);
    for (const job of this.jobsService.availableJobs()) {
      valid[job.Name] = true;
    }
    return valid;
  });
  // keyed by job name
  readonly jobDescriptions = computed<Record<string, string | null>>(() => {
    const descriptions: Record<string, string | null> = Object.create(null);
    for (const job of this.jobsService.availableJobs()) {
      descriptions[job.Name] = this.jobsService.getJobDescription(job.Name);
    }
    return descriptions;
  });
  // keyed by job name, only jobs with a non-empty config template are listed
  readonly configTemplates = computed<Record<string, DynamicConfig[]>>(() => {
    const templates: Record<string, DynamicConfig[]> = Object.create(null);
    for (const job of this.jobsService.availableJobs()) {
      const ct = this.jobsService.getConfigTemplate(job.Name);
      if (ct) {
        templates[job.Name] = ct;
      }
    }
    return templates;
  });
  readonly availableJobOptions = computed((): { name: string; label: string | null }[] =>
    this.jobsService.availableJobs().map(job => ({name: job.Name, label: this.backendTextService.getJobName(job.Name)})));


  error = '';

  constructor() {
    this.JobTriggerTypeMap = [
      {key: JobTriggerType.after, value: $localize`after`},
      {key: JobTriggerType.never, value: $localize`never`},
      {key: JobTriggerType.periodic, value: $localize`periodic`},
      {key: JobTriggerType.scheduled, value: $localize`scheduled`},
    ];
    this.periods = [
      $localize`Monday`, // 0
      $localize`Tuesday`, // 1
      $localize`Wednesday`, // 2
      $localize`Thursday`,
      $localize`Friday`,
      $localize`Saturday`,
      $localize`Sunday`,
      $localize`day`,
    ]; // 7


  }

  atTimeLocal(atTime: number): Date | null {
    if (isNaN(atTime)) {
      return null;
    }
    const d = new Date();
    d.setUTCHours(Math.floor(atTime / 60));
    d.setUTCMinutes(Math.floor(atTime % 60));
    return d;
  }


  ngOnInit(): void {
    this.jobsService.subscribeToProgress();
    this.jobsService.getAvailableMessengers().catch(console.error);
  }

  ngOnDestroy(): void {
    this.jobsService.unsubscribeFromProgress();
  }

  toggleDetails(scheduleName: string): void {
    this.showDetails[scheduleName] = !this.showDetails[scheduleName];
  }

  remove(schedule: JobScheduleDTO): void {
    this.schedules().splice(
      this.schedules().indexOf(schedule),
      1
    );
  }

  jobTypeChanged(schedule: JobScheduleDTO): void {
    const job = this.jobsService.availableJobs().find(
      (t) => t.Name === schedule.jobName
    );
    schedule.config = schedule.config || {};
    if (job?.ConfigTemplate) {
      job.ConfigTemplate.forEach(
        (ct) => (schedule.config[ct.id] = ct.defaultValue as never)
      );
    }
  }


  jobTriggerTypeChanged(
    triggerType: JobTriggerType,
    schedule: JobScheduleDTO
  ): void {
    switch (triggerType) {
      case JobTriggerType.never:
        schedule.trigger = new NeverJobTriggerConfig();
        break;
      case JobTriggerType.scheduled:
        schedule.trigger = new ScheduledJobTriggerConfig();
        (schedule.trigger as unknown as ScheduledJobTrigger).time = Date.now();
        break;

      case JobTriggerType.periodic:
        schedule.trigger = new PeriodicJobTriggerConfig();
        schedule.trigger.periodicity = 7;
        schedule.trigger.atTime = 0;
        break;

      case JobTriggerType.after:
        schedule.trigger = new AfterJobTriggerConfig();
        if (!(schedule.trigger as unknown as AfterJobTrigger).afterScheduleName && this.schedules().length > 1) {
          (schedule.trigger as unknown as AfterJobTrigger).afterScheduleName = this.schedules().find(s => s.name !== schedule.name)?.name;
        }
        break;
    }
  }

  setEmailArray(configElement: Record<string, unknown>, id: string, value: string): void {
    value = value.replace(new RegExp(',', 'g'), ';');
    value = value.replace(new RegExp(' ', 'g'), ';');
    configElement[id] = value
      .split(';').filter((i: string) => i != '');
  }

  getArray(configElement: Record<string, number[]>, id: string): string {
    return configElement[id] && Array.isArray(configElement[id]) ? configElement[id].join('; ') : '';
  }

  setNumberArray(configElement: Record<string, unknown>, id: string, value: string): void {
    value = value.replace(new RegExp(',', 'g'), ';');
    value = value.replace(new RegExp(' ', 'g'), ';');
    configElement[id] = value
      .split(';')
      .map((s: string) => parseInt(s, 10))
      .filter((i: number) => !isNaN(i) && i > 0);
  }


  public shouldIdent(curr: JobScheduleDTO, prev: JobScheduleDTO): boolean {
    return (
      curr &&
      curr.trigger.type === JobTriggerType.after &&
      prev &&
      prev.name === curr.trigger.afterScheduleName
    );
  }

  public sortedSchedules(): JobScheduleDTO[] {
    return (this.schedules() || [])
      .slice()
      .sort((a: JobScheduleDTO, b: JobScheduleDTO) => {
        return (
          this.getNextRunningDate(a, this.schedules()) -
          this.getNextRunningDate(b, this.schedules())
        );
      });
  }

  prepareNewJob(): void {
    const jobName = this.jobsService.availableJobs()[0].Name;
    this.newSchedule = new JobScheduleConfig('new job',
      jobName,
      new NeverJobTriggerConfig());

    // setup job specific config
    const job = this.jobsService.availableJobs().find(
      (t) => t.Name === jobName
    );
    this.newSchedule.config = this.newSchedule.config || {};
    if (job?.ConfigTemplate) {
      job.ConfigTemplate.forEach(
        (ct) => (this.newSchedule.config[ct.id] = ct.defaultValue as never)
      );
    }
    this.jobModalQL().at(0)!.show();
  }

  addNewJob(): void {
    // make unique job name
    const jobName = this.newSchedule.jobName;
    const count = this.schedules().filter(
      (s: JobScheduleDTO) => s.jobName === jobName
    ).length;
    this.newSchedule.name =
      count === 0
        ? jobName
        : this.backendTextService.getJobName(jobName) + ' ' + (count + 1);
    this.schedules().push(this.newSchedule);

    this.jobModalQL().at(0)!.hide();
    this.onChange(null); // trigger change detection after adding new job
  }

  getProgress(schedule: JobScheduleDTO): JobProgressDTO {
    return this.jobsService.getProgress(schedule);
  }

  private getNextRunningDate(
    sch: JobScheduleDTO,
    list: JobScheduleDTO[],
    depth = 0
  ): number {
    if (depth > list.length) {
      return 0;
    }
    if (sch.trigger.type === JobTriggerType.never) {
      return (
        list
          .map((s) => s.name)
          .sort()
          .indexOf(sch.name) * -1
      );
    }
    if (sch.trigger.type === JobTriggerType.after) {
      const parent = list.find(
        (s) => s.name === (sch.trigger as AfterJobTrigger).afterScheduleName
      );
      if (parent) {
        return this.getNextRunningDate(parent, list, depth + 1) + 0.001;
      }
    }
    const d = JobScheduleDTOUtils.getNextRunningDate(new Date(), sch);
    return d !== null ? d.getTime() : 0;
  }

  validate(): ValidationErrors | null {
    return null;
  }

  public onChange = (_value: unknown): void => {
    // empty
  };

  public onTouched = (): void => {
    // empty
  };

  public writeValue(obj: JobScheduleConfig[]): void {
    this.schedules.set(obj);
  }

  public registerOnChange(fn: (v: JobScheduleConfig[]) => void): void {
    this.onChange = () => fn(this.schedules());
  }

  public registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }


  AsMediaPickDTOArray(configElement: string | number | boolean | string[] | number[] | MediaPickDTO[]): MediaPickDTO[] {
    return configElement as MediaPickDTO[];
  }

  removeFromArray(configElement: unknown[], i: number): void {
    configElement.splice(i, 1);
  }

  AddNewSorting(configElement: string | number | boolean | string[] | number[] | MediaPickDTO[] | SortingMethod[]): void {
    (configElement as SortingMethod[]).push({method: SortByTypes.Date, ascending: true});
  }

  AddNewMediaPickDTO(configElement: string | number | boolean | string[] | number[] | MediaPickDTO[]): void {
    (configElement as MediaPickDTO[]).push({
      searchQuery: {type: SearchQueryTypes.any_text, value: ''} as TextSearch,
      sortBy: [{method: SortByTypes.Rating, ascending: true},
        {method: SortByTypes.PersonCount, ascending: true}],
      pick: 5
    });
  }

}
