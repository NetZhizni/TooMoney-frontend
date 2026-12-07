// Search concepts for the icon picker: what someone looking for a category or
// account icon types, mapped to the icons that fit it. Each concept's words in
// every app language live in ./keywords/<locale>.ts, so a search in any of
// those languages finds the same icons; icon names (English) are searched too.
//
// Icons are listed best-first: MDI export names, `si:<slug>` for Simple Icons
// logos, and last, `#<tag>` for every MDI icon with that tag in @mdi/svg's
// meta.json (a broad match, ranked below the listed icons).
// src/icons/__tests__/concepts.test.ts checks that every listed icon and tag exists.

export const ICON_CONCEPTS = {
  // Food and drink
  food: ['mdiFoodOutline', 'mdiFood', 'mdiSilverwareForkKnife', 'mdiFoodApple', 'mdiFoodVariant', '#Food / Drink'],
  groceries: ['mdiCartOutline', 'mdiBasketOutline', 'mdiFridgeOutline', 'mdiFoodAppleOutline', 'mdiCart', 'mdiBasket', 'mdiBreadSliceOutline', 'mdiStorefrontOutline', 'si:lidl'],
  restaurant: ['mdiSilverwareForkKnife', 'mdiSilverwareVariant', 'mdiSilverware', 'mdiFoodForkDrink', 'mdiRoomServiceOutline', 'mdiGlassWine'],
  cafe: ['mdiCoffeeOutline', 'mdiCoffee', 'mdiCoffeeToGoOutline', 'mdiCoffeeToGo', 'mdiTea', 'mdiTeaOutline', 'mdiCupOutline', 'si:starbucks'],
  fastFood: ['mdiHamburger', 'mdiFrenchFries', 'mdiPizza', 'mdiFoodDrumstickOutline', 'mdiFoodHotDog', 'mdiTaco', 'si:mcdonalds', 'si:kfc', 'si:burgerking'],
  foodDelivery: ['mdiMoped', 'mdiMopedOutline', 'mdiTruckDeliveryOutline', 'mdiFoodTakeoutBoxOutline', 'si:glovo', 'si:ubereats', 'si:deliveroo', 'si:doordash'],
  alcohol: ['mdiGlassWine', 'mdiBeerOutline', 'mdiBeer', 'mdiGlassCocktail', 'mdiBottleWineOutline', 'mdiGlassMugVariant', 'mdiGlassTulip'],
  sweets: ['mdiCupcake', 'mdiCandyOutline', 'mdiIceCream', 'mdiCakeVariantOutline', 'mdiCookieOutline', 'mdiCandycane', 'mdiCake'],
  fruitVeg: ['mdiFoodApple', 'mdiFruitCherries', 'mdiFruitWatermelon', 'mdiFruitGrapes', 'mdiFruitPineapple', 'mdiCarrot', 'mdiChiliMild', 'mdiMushroomOutline'],
  meatFish: ['mdiFoodSteak', 'mdiFoodDrumstick', 'mdiFish', 'mdiFoodTurkey', 'mdiPig', 'mdiCow'],
  smoking: ['mdiSmoking', 'mdiCigar', 'mdiSmokingPipe', 'mdiSmokingOff'],

  // Transport
  transport: ['mdiBus', 'mdiCarOutline', 'mdiTrainCar', 'mdiTram', 'mdiSubwayVariant', 'mdiTaxi', '#Transportation + Road', '#Transportation + Other', '#Transportation + Water'],
  car: ['mdiCarOutline', 'mdiCar', 'mdiCarHatchback', 'mdiCarSports', 'mdiCarSide', 'mdiCarKey', 'si:tesla', 'si:bmw', 'si:toyota', 'si:volkswagen', 'si:renault', 'si:skoda', 'si:hyundai', 'si:kia', 'si:audi', '#Automotive'],
  fuel: ['mdiGasStationOutline', 'mdiGasStation', 'mdiFuel', 'mdiEvStation', 'mdiEvPlugType2', 'mdiOil', 'si:shell'],
  taxi: ['mdiTaxi', 'mdiCarClock', 'mdiHandBackRightOutline', 'si:uber', 'si:lyft'],
  publicTransport: ['mdiBus', 'mdiBusMultiple', 'mdiSubwayVariant', 'mdiTram', 'mdiCardAccountDetailsOutline'],
  train: ['mdiTrainCar', 'mdiTrain', 'mdiTrainVariant', 'mdiSubway'],
  flights: ['mdiAirplane', 'mdiAirplaneTakeoff', 'mdiAirplaneLanding', 'mdiAirport', 'mdiTicketOutline', 'si:ryanair', 'si:wizzair', '#Transportation + Flying'],
  parking: ['mdiParking', 'mdiCarBrakeParking', 'mdiBoomGate', 'mdiGarage'],
  carService: ['mdiCarWrench', 'mdiCarCog', 'mdiCarWash', 'mdiTire', 'mdiOilLevel', 'mdiCarTireAlert', 'mdiCarBattery'],
  bicycle: ['mdiBicycle', 'mdiBike', 'mdiScooter', 'mdiScooterElectric', 'mdiMotorbike', 'mdiMoped'],

  // Home
  home: ['mdiHomeOutline', 'mdiHome', 'mdiHomeVariantOutline', 'mdiHomeCityOutline', 'mdiOfficeBuildingOutline', 'mdiHomeHeart'],
  rent: ['mdiHomeAccount', 'mdiKeyVariant', 'mdiKeyChainVariant', 'mdiHomeCityOutline', 'mdiFileSign', 'mdiHomeOutline'],
  utilities: ['mdiHomeLightningBoltOutline', 'mdiReceiptTextOutline', 'mdiLightningBoltOutline', 'mdiWaterOutline', 'mdiFire', 'mdiMeterElectricOutline', 'mdiTrashCanOutline'],
  electricity: ['mdiLightningBoltOutline', 'mdiLightningBolt', 'mdiLightbulbOutline', 'mdiPowerPlugOutline', 'mdiTransmissionTower', 'mdiMeterElectricOutline', 'mdiSolarPower'],
  water: ['mdiWaterOutline', 'mdiWater', 'mdiWaterPump', 'mdiShower', 'mdiWaterBoiler', 'mdiCupWater'],
  heating: ['mdiFire', 'mdiRadiator', 'mdiGasBurner', 'mdiThermometer', 'mdiHeatingCoil', 'mdiMeterGasOutline'],
  blackout: ['mdiFlashlight', 'mdiBatteryChargingHigh', 'mdiPowerPlugBatteryOutline', 'mdiCandle', 'mdiEngineOutline', 'mdiLightbulbOffOutline', 'mdiCarBattery'],
  internet: ['mdiWeb', 'mdiWifi', 'mdiRouterWireless', 'mdiEthernet', 'mdiServerNetwork'],
  mobile: ['mdiCellphone', 'mdiPhone', 'mdiSimOutline', 'mdiPhoneClassic', 'mdiCellphoneWireless', 'si:vodafone', '#Cellphone / Phone'],
  tv: ['mdiTelevision', 'mdiTelevisionClassic', 'mdiPlayBoxOutline', 'mdiMovieOpenOutline', 'mdiYoutubeTv', 'si:netflix', 'si:youtube', 'si:appletv'],
  subscriptions: ['mdiAutorenew', 'mdiCalendarSync', 'mdiRepeat', 'mdiCreditCardSyncOutline', 'si:netflix', 'si:spotify', 'si:youtube', 'si:icloud', 'si:applemusic', 'si:patreon', 'si:claude', 'si:notion', 'si:dropbox', 'si:duolingo'],
  furniture: ['mdiSofaOutline', 'mdiSofa', 'mdiBedOutline', 'mdiTableChair', 'mdiWardrobeOutline', 'mdiChairRolling', 'mdiLamp', 'si:ikea'],
  repair: ['mdiHammerWrench', 'mdiToolboxOutline', 'mdiFormatPaint', 'mdiWrenchOutline', 'mdiHammer', 'mdiTools', 'mdiScrewdriver', '#Hardware / Tools'],
  household: ['mdiSprayBottle', 'mdiBroom', 'mdiWashingMachine', 'mdiDishwasher', 'mdiPaperRollOutline', 'mdiBucketOutline', 'mdiToothbrushPaste', 'mdiBottleTonicOutline'],
  electronics: ['mdiLaptop', 'mdiMonitor', 'mdiTelevision', 'mdiHeadphones', 'mdiCellphone', 'mdiDesktopTowerMonitor', 'mdiTablet', 'mdiKeyboard', 'mdiMouse', 'si:apple', '#Device / Tech'],

  // Shopping
  shopping: ['mdiShoppingOutline', 'mdiShopping', 'mdiCartOutline', 'mdiStorefrontOutline', 'mdiTagOutline', 'mdiBagPersonalOutline', 'si:aliexpress', 'si:ebay', 'si:etsy', 'si:allegro', '#Shopping'],
  clothes: ['mdiTshirtCrewOutline', 'mdiHanger', 'mdiTshirtCrew', 'mdiShoeSneaker', 'mdiShoeFormal', 'mdiShoeHeel', 'mdiHatFedora', 'mdiTie', 'si:zara', 'si:nike', 'si:adidas', '#Clothing'],
  accessories: ['mdiRing', 'mdiDiamondStone', 'mdiWatch', 'mdiSunglasses', 'mdiGlasses', 'mdiBagPersonalOutline', 'mdiPurseOutline', 'mdiNecklace'],
  gifts: ['mdiGiftOutline', 'mdiGift', 'mdiGiftOpenOutline', 'mdiPartyPopper', 'mdiBalloon', 'mdiRibbon'],
  flowers: ['mdiFlower', 'mdiFlowerTulip', 'mdiFlowerOutline', 'mdiFlowerPoppy', 'mdiFlowerTulipOutline', 'mdiSpa'],
  holidays: ['mdiPartyPopper', 'mdiCakeVariant', 'mdiPineTree', 'mdiBalloon', 'mdiGlassFlute', 'mdiFirework', 'mdiEgg', '#Holiday'],

  // Health and beauty
  health: ['mdiMedicalBag', 'mdiHeartPulse', 'mdiHospitalBoxOutline', 'mdiStethoscope', 'mdiHospitalBuilding', 'mdiDoctor', 'mdiAmbulance', '#Medical / Hospital'],
  pharmacy: ['mdiPill', 'mdiPillMultiple', 'mdiMedicalBag', 'mdiBottleTonicPlusOutline', 'mdiMortarPestlePlus', 'mdiNeedle', 'mdiBandage'],
  dentist: ['mdiToothOutline', 'mdiTooth', 'mdiToothbrushPaste'],
  beauty: ['mdiLipstick', 'mdiFaceWomanShimmerOutline', 'mdiLotionOutline', 'mdiSpa', 'mdiMirror', 'mdiHotTub', 'mdiMeditation', '#Health / Beauty'],
  haircut: ['mdiContentCut', 'mdiHairDryerOutline', 'mdiFaceManShimmerOutline', 'mdiRazorDoubleEdge', 'mdiMirror'],
  sport: ['mdiDumbbell', 'mdiRun', 'mdiWeightLifter', 'mdiSoccer', 'mdiBasketball', 'mdiSwim', 'mdiYoga', 'mdiTennis', 'mdiBike', '#Sport'],

  // Leisure
  entertainment: ['mdiTicketOutline', 'mdiPartyPopper', 'mdiMovieOpenOutline', 'mdiGamepadVariantOutline', 'mdiDramaMasks', 'mdiMicrophoneVariant', 'mdiBowling', 'mdiFerrisWheel'],
  cinema: ['mdiMovieOpenOutline', 'mdiFilmstrip', 'mdiPopcorn', 'mdiTheater', 'mdiMovieRoll', 'mdiTicketOutline', 'si:netflix', '#Video / Movie'],
  games: ['mdiGamepadVariantOutline', 'mdiControllerClassicOutline', 'mdiDiceMultipleOutline', 'mdiPuzzleOutline', 'mdiChessKnight', 'mdiCards', 'si:steam', 'si:playstation', 'si:epicgames', 'si:twitch', '#Gaming / RPG'],
  music: ['mdiMusic', 'mdiMusicNote', 'mdiHeadphones', 'mdiGuitarAcoustic', 'mdiPiano', 'mdiMicrophoneVariant', 'si:spotify', 'si:youtubemusic', 'si:applemusic', '#Music'],
  books: ['mdiBookOpenPageVariantOutline', 'mdiBookOpenVariant', 'mdiBookshelf', 'mdiLibrary', 'mdiBookOutline', 'mdiNewspaperVariantOutline'],
  hobby: ['mdiPalette', 'mdiBrush', 'mdiCameraOutline', 'mdiNeedle', 'mdiGuitarAcoustic', 'mdiPuzzleOutline', 'mdiFishbowlOutline', '#Drawing / Art', '#Photography'],
  travel: ['mdiAirplane', 'mdiBagSuitcaseOutline', 'mdiBeach', 'mdiPalmTree', 'mdiMapMarkerOutline', 'mdiPassport', 'mdiEarth', 'mdiTent', 'mdiCompassOutline', 'si:airbnb', 'si:bookingdotcom', 'si:ryanair', 'si:wizzair'],
  hotel: ['mdiBedOutline', 'mdiBed', 'mdiBedKingOutline', 'mdiOfficeBuildingOutline', 'mdiRoomServiceOutline', 'si:airbnb', 'si:bookingdotcom'],
  nature: ['mdiTent', 'mdiPineTree', 'mdiCampfire', 'mdiHiking', 'mdiHook', 'mdiImageFilterHdr', 'mdiTree', '#Nature'],
  garden: ['mdiFlower', 'mdiSprout', 'mdiShovel', 'mdiWateringCan', 'mdiGreenhouse', 'mdiTree', 'mdiFlowerPollenOutline', '#Agriculture'],
  pets: ['mdiPaw', 'mdiDog', 'mdiCat', 'mdiFish', 'mdiBone', 'mdiRabbit', 'mdiBird', 'mdiDogService', '#Animal'],
  social: ['mdiMessageOutline', 'mdiChatOutline', 'mdiAccountGroupOutline', 'si:telegram', 'si:viber', 'si:whatsapp', 'si:instagram', 'si:facebook', 'si:tiktok', 'si:x', 'si:discord', '#Social Media'],
  software: ['mdiApplicationOutline', 'mdiCodeTags', 'mdiRobotOutline', 'mdiCloudOutline', 'si:claude', 'si:claudecode', 'si:anthropic', 'si:github', 'si:notion', 'si:figma', 'si:dropbox', 'si:icloud', 'si:deepl', 'si:google'],

  // Family and education
  kids: ['mdiHumanMaleFemaleChild', 'mdiBabyCarriage', 'mdiBabyFaceOutline', 'mdiTeddyBear', 'mdiHumanChild', 'mdiToyBrickOutline', 'mdiBabyBottleOutline', 'mdiHumanBabyChangingTable'],
  education: ['mdiSchoolOutline', 'mdiSchool', 'mdiBookEducationOutline', 'mdiHumanMaleBoard', 'mdiCertificateOutline', 'mdiNotebookOutline', 'mdiTranslate', 'si:duolingo'],
  stationery: ['mdiPencilOutline', 'mdiPencil', 'mdiPaperclip', 'mdiNotebookOutline', 'mdiPrinter', 'mdiScissorsCutting', 'mdiPen'],
  family: ['mdiAccountGroupOutline', 'mdiHumanMaleFemale', 'mdiHumanMaleFemaleChild', 'mdiHeartOutline', 'mdiAccountOutline', 'mdiHumanGreeting', '#People / Family', '#Account / User'],

  // Money
  salary: ['mdiCashMultiple', 'mdiBriefcaseOutline', 'mdiCashPlus', 'mdiWalletPlusOutline', 'mdiAccountCashOutline', 'mdiCalendarMonthOutline'],
  bonus: ['mdiStarOutline', 'mdiTrophyOutline', 'mdiGiftOutline', 'mdiCashPlus', 'mdiMedalOutline', 'mdiPartyPopper'],
  work: ['mdiBriefcaseOutline', 'mdiLaptop', 'mdiOfficeBuildingOutline', 'mdiStoreOutline', 'mdiHandshakeOutline', 'mdiAccountTieOutline', 'mdiDomain'],
  investments: ['mdiChartLine', 'mdiChartLineVariant', 'mdiFinance', 'mdiTrendingUp', 'mdiChartDonut', 'mdiChartBar', 'mdiBitcoin', 'si:binance'],
  crypto: ['mdiBitcoin', 'mdiEthereum', 'mdiCurrencyBtc', 'si:binance', 'si:bitcoin', 'si:ethereum', 'si:tether'],
  savings: ['mdiPiggyBankOutline', 'mdiPiggyBank', 'mdiSafe', 'mdiSafeSquareOutline', 'mdiTreasureChest', 'mdiPercentOutline', 'mdiBankOutline'],
  bank: ['mdiBank', 'mdiBankOutline', 'mdiCreditCardOutline', 'mdiBankTransfer', 'si:revolut', 'si:wise', 'si:monzo', 'si:n26', '#Banking'],
  card: ['mdiCreditCardOutline', 'mdiCreditCard', 'mdiCreditCardChipOutline', 'mdiContactlessPayment', 'mdiCreditCardMultipleOutline', 'si:visa', 'si:mastercard', 'si:applepay', 'si:googlepay', 'si:paypal'],
  cash: ['mdiCash', 'mdiCashMultiple', 'mdiWalletOutline', 'mdiCurrencyUah', 'mdiCurrencyUsd', 'mdiCurrencyEur', 'mdiCashRegister', '#Currency'],
  wallet: ['mdiWalletOutline', 'mdiWallet', 'mdiPurseOutline', 'mdiWalletBifoldOutline', 'si:applepay', 'si:googlepay', 'si:paypal'],
  debt: ['mdiHandCoinOutline', 'mdiCashMinus', 'mdiBankTransferOut', 'mdiCreditCardClockOutline', 'mdiScaleBalance', 'mdiAccountCashOutline'],
  taxes: ['mdiReceiptTextOutline', 'mdiFileDocumentOutline', 'mdiBankOutline', 'mdiPercentOutline', 'mdiScaleBalance', 'mdiGavel', 'mdiPoliceBadgeOutline'],
  insurance: ['mdiShieldCheckOutline', 'mdiUmbrellaOutline', 'mdiShieldHomeOutline', 'mdiShieldCar', 'mdiHandHeartOutline', 'mdiShieldAccountOutline'],
  charity: ['mdiHandHeartOutline', 'mdiHandHeart', 'mdiCharity', 'mdiHeartOutline', 'mdiHandsPray', 'si:patreon'],
  army: ['mdiShieldStarOutline', 'mdiTank', 'mdiAirplaneMarker', 'mdiMedalOutline', 'mdiFlagOutline', 'mdiShieldOutline', 'mdiQuadcopter'],
  exchange: ['mdiSwapHorizontal', 'mdiBankTransfer', 'mdiCurrencyUsd', 'mdiCurrencyEur', 'mdiSwapHorizontalCircleOutline', 'mdiCashSync', 'si:wise', 'si:revolut'],
  cashback: ['mdiCashRefund', 'mdiCreditCardRefundOutline', 'mdiPercentCircleOutline', 'mdiCashPlus', 'mdiSaleOutline'],
  sale: ['mdiTagOutline', 'mdiStorefrontOutline', 'mdiCashRegister', 'mdiHandCoinOutline', 'mdiSaleOutline'],
  pension: ['mdiHumanCane', 'mdiCashMultiple', 'mdiCalendarClockOutline', 'mdiAccountClockOutline'],
  parcels: ['mdiPackageVariantClosed', 'mdiTruckDeliveryOutline', 'mdiEmailOutline', 'mdiMailboxOutline', 'mdiPackageVariant', 'mdiTruckFastOutline'],
  religion: ['mdiChurch', 'mdiCandle', 'mdiHandsPray', 'mdiCross', '#Religion'],
  other: ['mdiDotsHorizontalCircleOutline', 'mdiDotsHorizontal', 'mdiHelpCircleOutline', 'mdiStarOutline', 'mdiShapeOutline'],
  logo: ['mdiApple', 'mdiGoogle', 'mdiMicrosoft', 'si:apple', 'si:google', '#Brand / Logo'],
  emoji: ['mdiEmoticonOutline', 'mdiEmoticonHappyOutline', 'mdiEmoticonCoolOutline', 'mdiHeartOutline', '#Emoji'],
} satisfies Record<string, string[]>

export type IconConceptId = keyof typeof ICON_CONCEPTS

/** A concept's words in one language, comma-separated: "кава, кавʼярня, чай". */
export type IconKeywords = Record<IconConceptId, string>
