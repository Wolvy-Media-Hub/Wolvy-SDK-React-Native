#import "WolvyPlayerModule.h"
#import "WolvyPlayerComponentView.h"

#import <WolvyPlayerSpec/WolvyPlayerSpec.h>

// The Swift header names AVFoundation types (the core's download delegate).
#import <AVFoundation/AVFoundation.h>

#if __has_include(<WolvyReactNative/WolvyReactNative-Swift.h>)
#import <WolvyReactNative/WolvyReactNative-Swift.h>
#else
#import "WolvyReactNative-Swift.h"
#endif

/// A string argument from JavaScript, or @"": iOS TurboModules don't check types, so a JavaScript
/// null, undefined or object can arrive where a string is declared.
static NSString *WolvyString(id value)
{
  return [value isKindOfClass:[NSString class]] ? (NSString *)value : @"";
}

@interface WolvyPlayerModule () <NativeWolvyPlayerModuleSpec>
@end

@implementation WolvyPlayerModule

// This React Native instance's views: two instances in one app (brownfield) may use the same
// tags, and each module finds only its own players.
@synthesize viewRegistry_DEPRECATED = _viewRegistry_DEPRECATED;

RCT_EXPORT_MODULE()

// The Wolvy core is main-thread only.
- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

/// The player of the <WolvyPlayer> with this view tag in this React Native instance, while mounted.
- (WolvyRNPlayer *)playerWithTag:(double)viewTag
{
  UIView *view = [_viewRegistry_DEPRECATED viewForReactTag:@((NSInteger)viewTag)];
  return [view isKindOfClass:[WolvyPlayerComponentView class]] ? ((WolvyPlayerComponentView *)view).player : nil;
}

/// Runs one command on the <WolvyPlayer> with this view tag. Rejections carry the web Player API's
/// error code, the message and, in userInfo, the reason, as on Android.
- (void)run:(double)viewTag
    command:(NSString *)command
       args:(NSDictionary *)args
    resolve:(RCTPromiseResolveBlock)resolve
     reject:(RCTPromiseRejectBlock)reject
{
  WolvyRNPlayer *player = [self playerWithTag:viewTag];
  if (player == nil) {
    reject(@"destroyed", @"The player view is not mounted.", nil);
    return;
  }
  [player run:command
         args:args
      resolve:^(id result) {
        resolve(result);
      }
       reject:^(NSString *code, NSString *message, NSString *reason) {
         NSDictionary *info = reason != nil ? @{@"reason" : reason} : @{};
         reject(code, message, [NSError errorWithDomain:@"net.wolvy.player" code:0 userInfo:info]);
       }];
}

- (void)load:(double)viewTag
             videoId:(NSString *)videoId
           accountId:(double)accountId
         viewerToken:(NSString *)viewerToken
    hasTokenProvider:(BOOL)hasTokenProvider
            autoplay:(BOOL)autoplay
      preferDownload:(BOOL)preferDownload
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag
      command:@"load"
         args:@{
           @"videoId" : WolvyString(videoId),
           @"accountId" : @(accountId),
           @"viewerToken" : WolvyString(viewerToken),
           @"hasTokenProvider" : @(hasTokenProvider),
           @"autoplay" : @(autoplay),
           @"preferDownload" : @(preferDownload)
         }
      resolve:resolve
       reject:reject];
}

- (void)play:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"play" args:@{} resolve:resolve reject:reject];
}

- (void)pause:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"pause" args:@{} resolve:resolve reject:reject];
}

- (void)seek:(double)viewTag seconds:(double)seconds resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"seek" args:@{@"seconds" : @(seconds)} resolve:resolve reject:reject];
}

- (void)mute:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"mute" args:@{} resolve:resolve reject:reject];
}

- (void)unmute:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"unmute" args:@{} resolve:resolve reject:reject];
}

- (void)setVolume:(double)viewTag volume:(double)volume resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"setVolume" args:@{@"volume" : @(volume)} resolve:resolve reject:reject];
}

- (void)setPlaybackRate:(double)viewTag rate:(double)rate resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"setPlaybackRate" args:@{@"rate" : @(rate)} resolve:resolve reject:reject];
}

- (void)setQuality:(double)viewTag height:(double)height resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"setQuality" args:@{@"height" : @(height)} resolve:resolve reject:reject];
}

- (void)setCaptions:(double)viewTag language:(NSString *)language resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"setCaptions" args:@{@"language" : WolvyString(language)} resolve:resolve reject:reject];
}

- (void)retry:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"retry" args:@{} resolve:resolve reject:reject];
}

- (void)getState:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"getState" args:@{} resolve:resolve reject:reject];
}

- (void)getQualities:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"getQualities" args:@{} resolve:resolve reject:reject];
}

- (void)getCaptions:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"getCaptions" args:@{} resolve:resolve reject:reject];
}

- (void)getProgress:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"getProgress" args:@{} resolve:resolve reject:reject];
}

- (void)getVideoInfo:(double)viewTag resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:viewTag command:@"getVideoInfo" args:@{} resolve:resolve reject:reject];
}

- (void)resolveViewerToken:(double)viewTag requestId:(double)requestId token:(NSString *)token error:(NSString *)error
{
  [[self playerWithTag:viewTag] resolveToken:(NSInteger)requestId token:WolvyString(token) error:WolvyString(error)];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeWolvyPlayerModuleSpecJSI>(params);
}

@end
