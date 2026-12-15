import {GPSMetadata} from './PhotoDTO';

export enum SearchQueryTypes {
  AND = 1,
  OR,
  SOME_OF,
  UNKNOWN_RELATION = 99999,

  // non-text metadata
  // |- range types
  date = 10,
  rating = 12,
  resolution = 14,
  person_count = 16,

  distance = 50,
  orientation,


  date_pattern = 60,

  // lists of media, e.g. what an extension found for its search term
  media_ids = 70,
  media_paths = 71,

  // the search term of an extension, e.g. `similar:(red car)`
  extension = 90,

  // TEXT search types
  any_text = 100,
  caption,
  directory,
  file_name,
  keyword,
  person,
  position,


}

export const ListSearchQueryTypes = [
  SearchQueryTypes.AND,
  SearchQueryTypes.OR,
  SearchQueryTypes.SOME_OF,
];
export const TextSearchQueryTypes = [
  SearchQueryTypes.any_text,
  SearchQueryTypes.caption,
  SearchQueryTypes.directory,
  SearchQueryTypes.file_name,
  SearchQueryTypes.keyword,
  SearchQueryTypes.person,
  SearchQueryTypes.position,
];
export const RangeSearchQueryTypes = [
  SearchQueryTypes.date,
  SearchQueryTypes.rating,
  SearchQueryTypes.resolution,
  SearchQueryTypes.person_count,
];


export const MetadataSearchQueryTypes = [
  SearchQueryTypes.distance,
  SearchQueryTypes.orientation,
]
  .concat(RangeSearchQueryTypes)
  .concat(TextSearchQueryTypes);


/**
 * Media by their id. Ids are only valid in one DB: they change when the app rebuilds it.
 * Not for saved searches (albums, sharings, settings); an extension keeps them with `extension.gallery.dbId`.
 */
export interface MediaIdsSearch extends NegatableSearchQuery {
  type: SearchQueryTypes.media_ids;
  ids: number[];
}

/**
 * Media by their path: relative to the media folder, with '/' separators, e.g. '2024/Trip/IMG_1.jpg'.
 */
export interface MediaPathsSearch extends NegatableSearchQuery {
  type: SearchQueryTypes.media_paths;
  paths: string[];
}

/**
 * The search term of an extension, e.g. `similar:(red car)` (see `extension.search.addKeyword`).
 * The extension turns it into a query of the app's own types before the search runs.
 */
export interface ExtensionSearch extends NegatableSearchQuery {
  type: SearchQueryTypes.extension;
  keyword: string;
  value: string;
  /** Only set by the app (block lists): the search box has no negation for extension terms. */
  negate?: boolean;
}

export enum TextSearchQueryMatchTypes {
  exact_match = 1,
  like = 2, // default value
  globMatch = 3, // support for glob * and ? characters. Uses keyword~:"" or !~:"" annotation. !~:() not supported.
}

export interface SearchQueryDTO {
  type: SearchQueryTypes;
}

export interface NegatableSearchQuery extends SearchQueryDTO {
  negate?: boolean; // if true negates the expression
}

export interface SearchListQuery extends SearchQueryDTO {
  list: SearchQueryDTO[];
}

export interface ANDSearchQuery extends SearchQueryDTO, SearchListQuery {
  type: SearchQueryTypes.AND;
  list: SearchQueryDTO[];
}

export interface ORSearchQuery extends SearchQueryDTO, SearchListQuery {
  type: SearchQueryTypes.OR;
  list: SearchQueryDTO[];
}

export interface SomeOfSearchQuery extends SearchQueryDTO, SearchListQuery {
  type: SearchQueryTypes.SOME_OF;
  list: NegatableSearchQuery[];
  min?: number; // at least this number of items
}

export interface TextSearch extends NegatableSearchQuery {
  type:
    | SearchQueryTypes.any_text // keyword can be omitted for single word, like match type with any text
    | SearchQueryTypes.person
    | SearchQueryTypes.keyword
    | SearchQueryTypes.position
    | SearchQueryTypes.caption
    | SearchQueryTypes.file_name
    | SearchQueryTypes.directory;
  matchType?: TextSearchQueryMatchTypes;
  value: string;
}

/**
 * A text search that always searches for directories.
 * Directory allow / block lists and the directory query of a sharing are built from these.
 */
export interface DirectorySearch extends TextSearch {
  type: SearchQueryTypes.directory;
}

export interface DistanceSearch extends NegatableSearchQuery {
  type: SearchQueryTypes.distance;
  from: {
    value?: string;
    GPSData?: GPSMetadata;
  };
  distance: number; // in kms
}

export interface RangeSearch extends NegatableSearchQuery {
  min?: number;
  max?: number;
}

export interface DateSearch extends RangeSearch {
  type: SearchQueryTypes.date;
  min?: number;
  max?: number;
}


export interface RatingSearch extends RangeSearch {
  type: SearchQueryTypes.rating;
  min?: number;
  max?: number;
}


export interface PersonCountSearch extends RangeSearch {
  type: SearchQueryTypes.person_count;
  min?: number;
  max?: number;
}


export interface ResolutionSearch extends RangeSearch {
  type: SearchQueryTypes.resolution;
  min?: number;
  max?: number; // in megapixels
}


export interface OrientationSearch {
  type: SearchQueryTypes.orientation;
  landscape: boolean;
}

export enum DatePatternFrequency {
  every_week = 1, every_month, every_year,
  days_ago = 10, weeks_ago, months_ago, years_ago
}

export interface DatePatternSearch extends NegatableSearchQuery {
  type: SearchQueryTypes.date_pattern;
  daysLength: number; // days
  frequency: DatePatternFrequency;
  agoNumber?: number;
  negate?: boolean;
}

