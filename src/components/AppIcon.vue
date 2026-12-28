<template>
  <component :is="resolved" :size="size" :stroke-width="strokeWidth" aria-hidden="true" />
</template>

<script setup>
import { computed } from 'vue'
import {
  Droplets, Dumbbell, BookOpen, Brain, HeartPulse, Heart, Sun, Moon, Footprints, Salad, Bed,
  PenLine, Music, Bike, Pill, Leaf, Coffee, Sparkles, Smile, Shield, Timer, Wallet, PhoneOff,
  StretchHorizontal, Apple, GlassWater, Target, Trophy, Rocket, Briefcase, GraduationCap,
  PiggyBank, Plane, Home, Camera, Palette, Globe, Star, Sprout, Mountain, Flame, Crown,
  NotebookPen, Feather, Flag, BookOpenCheck, Library, CheckCircle2, ListChecks, Award, Folder,
  ShoppingBag, Utensils, Bus, Receipt, PartyPopper, Laptop, Gift, TrendingUp, Book, Cake,
  Stethoscope, Users, Palmtree, Lightbulb, MoreHorizontal, User,
  Volleyball, Waves, PersonStanding, Weight, BowArrow, Medal, Goal
} from 'lucide-vue-next'
import { BadmintonIcon, TableTennisIcon, BasketballIcon, SoccerIcon } from './icons/sportGlyphs'

const ICONS = {
  droplets: Droplets,
  dumbbell: Dumbbell,
  'book-open': BookOpen,
  brain: Brain,
  'heart-pulse': HeartPulse,
  heart: Heart,
  sun: Sun,
  moon: Moon,
  footprints: Footprints,
  salad: Salad,
  bed: Bed,
  'pen-line': PenLine,
  music: Music,
  bike: Bike,
  pill: Pill,
  leaf: Leaf,
  coffee: Coffee,
  sparkles: Sparkles,
  smile: Smile,
  shield: Shield,
  timer: Timer,
  wallet: Wallet,
  'phone-off': PhoneOff,
  'stretch-horizontal': StretchHorizontal,
  apple: Apple,
  'glass-water': GlassWater,
  target: Target,
  trophy: Trophy,
  rocket: Rocket,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  'piggy-bank': PiggyBank,
  plane: Plane,
  home: Home,
  camera: Camera,
  palette: Palette,
  globe: Globe,
  star: Star,
  sprout: Sprout,
  mountain: Mountain,
  flame: Flame,
  crown: Crown,
  'notebook-pen': NotebookPen,
  feather: Feather,
  flag: Flag,
  'book-open-check': BookOpenCheck,
  library: Library,
  'check-circle-2': CheckCircle2,
  'list-checks': ListChecks,
  award: Award,
  folder: Folder,
  'shopping-bag': ShoppingBag,
  utensils: Utensils,
  bus: Bus,
  receipt: Receipt,
  'party-popper': PartyPopper,
  laptop: Laptop,
  gift: Gift,
  'trending-up': TrendingUp,
  book: Book,
  cake: Cake,
  stethoscope: Stethoscope,
  users: Users,
  palmtree: Palmtree,
  lightbulb: Lightbulb,
  'more-horizontal': MoreHorizontal,
  user: User,

  // Sport / movement
  walk: Footprints,
  badminton: BadmintonIcon,
  'table-tennis': TableTennisIcon,
  basketball: BasketballIcon,
  soccer: SoccerIcon,
  volleyball: Volleyball,
  waves: Waves,
  'person-standing': PersonStanding,
  weight: Weight,
  'bow-arrow': BowArrow,
  medal: Medal,
  goal: Goal
}

const props = defineProps({
  name: { type: String, default: 'sparkles' },
  size: { type: [Number, String], default: 20 },
  strokeWidth: { type: [Number, String], default: 2.2 }
})

const resolved = computed(() => ICONS[props.name] || Sparkles)
</script>
