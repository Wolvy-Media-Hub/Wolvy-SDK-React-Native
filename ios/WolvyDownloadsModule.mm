#import <Foundation/Foundation.h>
#import <React/RCTInvalidating.h>
#import <UIKit/UIKit.h>

#import <WolvyPlayerSpec/WolvyPlayerSpec.h>

// The Swift header names AVFoundation types (the core's download delegate).
#import <AVFoundation/AVFoundation.h>

#if __has_include(<WolvyReactNative/WolvyReactNative-Swift.h>)
#import <WolvyReactNative/WolvyReactNative-Swift.h>
#else
#import "WolvyReactNative-Swift.h"
#endif

/// JavaScript's WolvyDownloads: passes commands to WolvyRNDownloads (Swift) on the main thread, as
/// the core requires, and its events and token requests to JavaScript. Rejections carry the web
/// Player API's error code, the message and, in userInfo, the reason, as on Android. Declared here
/// only: codegen finds it by its name (package.json, modulesProvider), and its base class is C++.
@interface WolvyDownloadsModule : NativeWolvyDownloadsModuleSpecBase <NativeWolvyDownloadsModuleSpec, RCTInvalidating>
@end

/// Opens the downloads when the app has finished launching if it has downloaded before, without
/// waiting for JavaScript to make the module: unfinished downloads go on, and offline plays,
/// revocations and renewals are handled from the app's start. Apps that only stream never open them.
@interface WolvyDownloadsLaunch : NSObject
@end

@implementation WolvyDownloadsLaunch

+ (void)load
{
  [[NSNotificationCenter defaultCenter] addObserverForName:UIApplicationDidFinishLaunchingNotification
                                                    object:nil
                                                     queue:[NSOperationQueue mainQueue]
                                                usingBlock:^(__unused NSNotification *note) {
                                                  [WolvyRNDownloads openIfUsed];
                                                }];
}

@end

/// A string argument from JavaScript, or @"": iOS TurboModules don't check types, so a JavaScript
/// null, undefined or object can arrive where a string is declared.
static NSString *WolvyString(id value)
{
  return [value isKindOfClass:[NSString class]] ? (NSString *)value : @"";
}

@implementation WolvyDownloadsModule {
  WolvyRNDownloads *_downloads;
}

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

/// Made on the first command (an app that has downloaded before opened the core at launch,
/// WolvyDownloadsLaunch). Main thread.
- (WolvyRNDownloads *)downloads
{
  if (_downloads == nil) {
    _downloads = [WolvyRNDownloads new];
    __weak WolvyDownloadsModule *weakSelf = self;
    _downloads.onEvent = ^(NSString *name, NSString *data) {
      [weakSelf send:@"onDownloadEvent" value:@{@"name" : name, @"data" : data}];
    };
    _downloads.onTokenRequest = ^(NSInteger requestId, NSString *videoId, double accountId) {
      [weakSelf send:@"onTokenRequest"
               value:@{@"requestId" : @(requestId), @"videoId" : videoId, @"accountId" : @(accountId)}];
    };
  }
  return _downloads;
}

- (void)send:(NSString *)event value:(NSDictionary *)value
{
  if (!_eventEmitterCallback) {
    return;
  }
  if ([event isEqualToString:@"onTokenRequest"]) {
    [self emitOnTokenRequest:value];
  } else {
    [self emitOnDownloadEvent:value];
  }
}

- (void)run:(NSString *)command
       args:(NSDictionary *)args
    resolve:(RCTPromiseResolveBlock)resolve
     reject:(RCTPromiseRejectBlock)reject
{
  [[self downloads] run:command
                   args:args
                resolve:^(id result) {
                  resolve(result);
                }
                 reject:^(NSString *code, NSString *message, NSString *reason) {
                   NSDictionary *info = reason != nil ? @{@"reason" : reason} : @{};
                   reject(code, message, [NSError errorWithDomain:@"net.wolvy.player" code:0 userInfo:info]);
                 }];
}

- (void)download:(NSString *)videoId
           accountId:(double)accountId
         viewerToken:(NSString *)viewerToken
    hasTokenProvider:(BOOL)hasTokenProvider
           maxHeight:(double)maxHeight
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"download"
         args:@{
           @"videoId" : WolvyString(videoId),
           @"accountId" : @(accountId),
           @"viewerToken" : WolvyString(viewerToken),
           @"hasTokenProvider" : @(hasTokenProvider),
           @"maxHeight" : @(maxHeight)
         }
      resolve:resolve
       reject:reject];
}

- (void)pause:(NSString *)videoId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"pause" args:@{@"videoId" : WolvyString(videoId)} resolve:resolve reject:reject];
}

- (void)resume:(NSString *)videoId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"resume" args:@{@"videoId" : WolvyString(videoId)} resolve:resolve reject:reject];
}

- (void)remove:(NSString *)videoId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"remove" args:@{@"videoId" : WolvyString(videoId)} resolve:resolve reject:reject];
}

- (void)removeAll:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"removeAll" args:@{} resolve:resolve reject:reject];
}

- (void)list:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"list" args:@{} resolve:resolve reject:reject];
}

- (void)get:(NSString *)videoId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"get" args:@{@"videoId" : WolvyString(videoId)} resolve:resolve reject:reject];
}

- (void)sync:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self run:@"sync" args:@{} resolve:resolve reject:reject];
}

- (void)listen
{
  [self run:@"listen"
         args:@{}
      resolve:^(id result) {
      }
       reject:^(NSString *code, NSString *message, NSError *error) {
       }];
}

- (void)setTokenProvider:(BOOL)enabled
{
  [self run:@"setTokenProvider"
         args:@{@"enabled" : @(enabled)}
      resolve:^(id result) {
      }
       reject:^(NSString *code, NSString *message, NSError *error) {
       }];
}

- (void)resolveViewerToken:(double)requestId token:(NSString *)token error:(NSString *)error
{
  [_downloads resolveToken:(NSInteger)requestId token:WolvyString(token) error:WolvyString(error)];
}

- (void)invalidate
{
  WolvyRNDownloads *downloads = _downloads;
  dispatch_async(dispatch_get_main_queue(), ^{
    [downloads releaseDownloads];
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeWolvyDownloadsModuleSpecJSI>(params);
}

@end
