-- Executed only by the disposable Studio instance in a new, unsaved baseplate.
-- The three substitutions are server-issued base64 and numeric IDs only.
assert(game.PlaceId == 0, "Rayro needs an empty baseplate")
local raw = game:GetService("EncodingService"):Base64Decode(buffer.fromstring("%%RBXM%%"))
local list = game:GetService("SerializationService"):DeserializeInstancesAsync(raw)
local mask = list[1]
assert(#list == 1 and mask:IsA("Accessory") and mask.AccessoryType == Enum.AccessoryType.Face, "Face")
for _, item in mask:GetDescendants() do
    assert(not item:IsA("LuaSourceContainer"), "Script")
end
local part = mask.Handle
local mesh = part.Mesh
assert(part:IsA("BasePart") and mesh:IsA("SpecialMesh"), "Handle")
assert(part.FaceCenterAttachment:IsA("Attachment"), "Attachment")
assert(mesh.MeshId:match("%d+") == "%%MESH%%" and mesh.TextureId:match("%d+") == "%%IMAGE%%", "IDs")
local view = mask.ThumbnailConfiguration
assert(view.ThumbnailCameraTarget.Value == part and view.ThumbnailCameraValue:IsA("CFrameValue"), "Thumbnail")
mask.Parent = workspace

-- Keep the accessory, all its stored offsets and thumbnail settings intact.
local camera = workspace.CurrentCamera
if camera then
    local center = part.Position + part.CFrame:VectorToWorldSpace(mesh.Offset)
    camera.CFrame = CFrame.lookAt(center + part.CFrame.LookVector * 4.5, center)
    camera.Focus = CFrame.new(center)
end
local select = game:GetService("Selection")
select:Set({mask})
assert(select:Get()[1] == mask, "Selection")
print("RAYRO_FACE_SELECTED")
