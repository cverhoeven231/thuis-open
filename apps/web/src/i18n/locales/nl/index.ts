import type { Messages } from '../../index';
import type { en } from '../en';
import common from './common';
import app from './app';
import settings from './settings';
import insights from './insights';
import errors from './errors';
import time from './time';
import overview from './overview';
import room from './room';
import lights from './lights';
import climate from './climate';
import music from './music';
import vacuum from './vacuum';
import weather from './weather';
import calendar from './calendar';
import shopping from './shopping';
import energy from './energy';
import solar from './solar';
import trains from './trains';
import scene from './scene';
import planner from './planner';
import setup from './setup';
import hallway from './hallway';

export const nl: Messages<typeof en> = {
  common,
  app,
  settings,
  insights,
  errors,
  time,
  overview,
  room,
  lights,
  climate,
  music,
  vacuum,
  weather,
  calendar,
  shopping,
  energy,
  solar,
  trains,
  scene,
  planner,
  setup,
  hallway,
};
