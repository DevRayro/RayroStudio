-- All mutations in this check happen in a disconnected folder. The original place stays untouched.
local source = workspace:FindFirstChild("template")
local old = workspace:FindFirstChild("old")
assert(source and source:IsA("Accessory"), "TEMPLATE_MISSING")
assert(old and old:IsA("Folder"),"OLD_MISSING")
local sandbox = Instance.new("Folder")
source:Clone().Parent = sandbox
old:Clone().Parent = sandbox
local before = #sandbox.old:GetChildren()
local test = {id="test-"..cfg.id, name="Rayro inspection", image="1", group=cfg.group, expectedMesh=cfg.expectedMesh}
assert(prepare(sandbox,test).done,"COPY_MISSING")
local copy=sandbox:FindFirstChild(test.name)
assert(copy and copy.Handle.Mesh.TextureId=="rbxassetid://1","COPY_MISSING")
assert(copy.ThumbnailConfiguration.ThumbnailCameraTarget.Value==copy.Handle,"CAMERA_MISSING")
assert(copy.ThumbnailConfiguration.ThumbnailCameraValue.Value==source.ThumbnailConfiguration.ThumbnailCameraValue.Value,"CAMERA_MISSING")
assert(prepare(sandbox,test).unchanged,"DUPLICATE")
test.archive=true
test.marketId="1"
local archived=prepare(sandbox,test)
assert(copy.Parent==sandbox.old and #sandbox.old:GetChildren()==before+1,"OLD_MISSING")
assert(prepare(sandbox,test).unchanged,"DUPLICATE")
-- Exercise the read-back and undo code on a second disposable clone only.
test.id=test.id.."-undo"
test.marketId=nil
test.archive=false
test.review=true
assert(prepare(sandbox,test).retry,"COPY_CONFLICT")
test.review=false
assert(prepare(sandbox,test).done,"COPY_MISSING")
test.review=true
assert(prepare(sandbox,test).unchanged,"COPY_CONFLICT")
test.withdraw=true
assert(prepare(sandbox,test).retry,"COPY_CONFLICT")
test.review=false
assert(prepare(sandbox,test).absent,"COPY_CONFLICT")
test.review=true
assert(prepare(sandbox,test).absent and sandbox.template and #sandbox.old:GetChildren()==before+1,"COPY_CONFLICT")
local reference = source.Handle.Mesh.TextureId:match("%d+")
sandbox:Destroy()
local report={done=true,original=reference,oldCount=before,nextZ=archived.z,version=game.PlaceVersion}
if inspectAccessory then
    local ok,result=pcall(inspectAccessory,source)
    if ok then report.inspection=result end
end
return report
